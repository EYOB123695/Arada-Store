import { Router } from "express";
import { z } from "zod";
import { currentSessionId, currentUser, requireUser, type SessionCookie } from "../auth/middleware.js";
import { enforceLimits } from "../auth/rate-limit.js";
import type { Pool } from "../db/pool.js";
import { ApiError } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { saleEvents } from "../observability/metrics.js";
import { createOrder } from "../orders/repository.js";
import { contact, idempotencyKey, orderLimit } from "../orders/routes.js";
import { createSale, endSale, listSales } from "./admin.js";
import type { Admissions } from "./admission.js";
import { listOpenSales } from "./repository.js";
import type { WaitingRoom } from "./waiting-room.js";

const saleId = z.object({ id: z.uuid() });

const saleOrder = z.object({
  quantity: z.int().min(1).max(20),
  contact,
  expectedTotalMinor: z.int().positive(),
  admission: z.string().max(500),
});

const newSale = z.object({
  id: z.uuid(),
  productId: z.int().positive(),
  priceMinor: z.int("Enter a price.").positive("Enter a price.").max(2_147_483_647),
  quantity: z.int("Enter a whole number.").min(1, "Offer at least 1 piece.").max(100_000),
  perCustomer: z.int("Enter a whole number.").min(1).max(20, "One person can buy at most 20."),
  admitPerMinute: z.int("Enter a whole number.").min(1).max(6000, "Let in at most 6000 a minute.").default(60),
  startsAt: z.iso.datetime({ offset: true }).transform((text) => new Date(text)).optional(),
  minutes: z.int("Enter a whole number.").min(1).max(7 * 24 * 60, "A sale can last at most 7 days."),
});

interface SaleDependencies {
  pool: Pool;
  cookie: SessionCookie;
  room: WaitingRoom;
  admissions: Admissions;
  holdMinutes: number;
}

export function saleRoutes({ pool, cookie, room, admissions, holdMinutes }: SaleDependencies): Router {
  const router = Router();
  const signedIn = requireUser(pool, cookie);

  router.get("/", async (_req, res) => {
    res.json({ items: await listOpenSales(pool) });
  });

  router.get("/:id", async (req, res) => {
    const sale = await room.look(validate(saleId, req.params).id);
    // The browser counts down with our clock, because its own may be wrong.
    res.json({ ...sale, serverTime: new Date() });
  });

  router.get("/:id/place", signedIn, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await room.placeOf(validate(saleId, req.params).id, currentUser(res).id, currentSessionId(res)));
  });

  router.post("/:id/place", signedIn, async (req, res) => {
    res.json(await room.join(validate(saleId, req.params).id, currentUser(res).id, currentSessionId(res)));
  });

  router.post("/:id/orders", signedIn, async (req, res) => {
    const { id } = validate(saleId, req.params);
    const user = currentUser(res);
    const sessionId = currentSessionId(res);
    const key = validate(idempotencyKey, req.headers)["idempotency-key"];
    const { quantity, admission, ...input } = validate(saleOrder, req.body);
    const turn = admissions.read(admission, id, user.id, sessionId);
    if (!turn) {
      saleEvents.inc({ event: "refused" });
      throw new ApiError(403, "bad_admission", "This is not your turn. Join the queue first.");
    }
    await enforceLimits(pool, res, [orderLimit(user.id)]);
    const { product } = await room.look(id);
    const { order, created } = await createOrder(
      pool,
      user.id,
      key,
      { items: [{ productId: product.id, quantity }], ...input },
      holdMinutes,
      { ...turn, use: (tx, orderId) => room.useTurn(tx, turn, sessionId, orderId) },
    );
    if (created) saleEvents.inc({ event: "ordered" });
    res.status(created ? 201 : 200).json(order);
  });

  return router;
}

export function adminSaleRoutes(pool: Pool, cookie: SessionCookie): Router {
  const router = Router();
  router.use(requireUser(pool, cookie, "admin"));

  router.get("/", async (_req, res) => {
    res.json({ items: await listSales(pool) });
  });

  router.post("/", async (req, res) => {
    await createSale(pool, validate(newSale, req.body), currentUser(res).id);
    res.status(201).json({ items: await listSales(pool) });
  });

  router.post("/:id/end", async (req, res) => {
    await endSale(pool, validate(saleId, req.params).id);
    res.json({ items: await listSales(pool) });
  });

  return router;
}

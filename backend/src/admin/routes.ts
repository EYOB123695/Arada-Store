import { Router } from "express";
import { z } from "zod";
import { currentUser, requireUser, type SessionCookie } from "../auth/middleware.js";
import type { Cache } from "../cache/cache.js";
import type { Pool } from "../db/pool.js";
import { countDeliveries, listDeadDeliveries, retryDelivery } from "../events/admin.js";
import { validate } from "../http/validate.js";
import type { PaymentService } from "../payments/service.js";
import {
  changeStock, countOrders, findAdminOrder, fulfilOrder, listOrders, listStock, listStockChanges, orderViews, stockReasons,
} from "./repository.js";

const listQuery = z.object({
  view: z.enum(orderViews).default("to_pack"),
  number: z.coerce.number().int().min(1).max(2_147_483_647).optional(),
  after: z.coerce.number().int().min(1).max(2_147_483_647).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const step = z.object({
  status: z.enum(["packed", "shipped", "delivered"]),
  note: z.string().trim().max(300, "Use at most 300 characters.").transform((text) => text || undefined).optional(),
});

const stockChange = z.object({
  id: z.uuid(),
  change: z.int("Enter a whole number.").min(-100_000).max(100_000).refine((value) => value !== 0, "Enter a number other than 0."),
  reason: z.enum(stockReasons),
});

const uuid = z.object({ id: z.uuid() });
const deliveryId = z.object({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
const productId = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

export function adminRoutes(pool: Pool, cookie: SessionCookie, payments: PaymentService, cache: Cache): Router {
  const router = Router();
  // One check in front of everything below, so a new route cannot forget it.
  router.use(requireUser(pool, cookie, "admin"));

  router.get("/orders", async (req, res) => {
    const [page, counts] = await Promise.all([listOrders(pool, validate(listQuery, req.query)), countOrders(pool)]);
    res.json({ ...page, counts });
  });

  router.get("/orders/:id", async (req, res) => {
    res.json(await findAdminOrder(pool, validate(uuid, req.params).id));
  });

  router.post("/orders/:id/status", async (req, res) => {
    const { id } = validate(uuid, req.params);
    const { status, note } = validate(step, req.body);
    await fulfilOrder(pool, id, status, currentUser(res).id, note);
    res.json(await findAdminOrder(pool, id));
  });

  /** Notes that a person sent the money back in the Chapa dashboard. It does not move any money. */
  router.post("/payments/:id/refunded", async (req, res) => {
    const orderId = await payments.markRefunded(validate(uuid, req.params).id, currentUser(res).id);
    res.json(await findAdminOrder(pool, orderId));
  });

  /** Order events that no worker could handle. */
  router.get("/events", async (_req, res) => {
    const [dead, counts] = await Promise.all([listDeadDeliveries(pool), countDeliveries(pool)]);
    res.json({ dead, counts });
  });

  router.post("/events/:id/retry", async (req, res) => {
    await retryDelivery(pool, validate(deliveryId, req.params).id);
    res.json({ dead: await listDeadDeliveries(pool), counts: await countDeliveries(pool) });
  });

  router.get("/stock", async (_req, res) => {
    const [items, changes] = await Promise.all([listStock(pool), listStockChanges(pool)]);
    res.json({ items, changes });
  });

  router.post("/stock/:id", async (req, res) => {
    const result = await changeStock(pool, validate(productId, req.params).id, validate(stockChange, req.body), currentUser(res).id);
    // After the change is saved. The other way round, someone could load the old stock into the fresh cache.
    await cache.forgetAll();
    res.json(result);
  });

  return router;
}

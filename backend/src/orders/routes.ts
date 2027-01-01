import { Router } from "express";
import { z } from "zod";
import { currentUser, requireUser, type SessionCookie } from "../auth/middleware.js";
import { enforceLimits } from "../auth/rate-limit.js";
import type { Pool } from "../db/pool.js";
import { notFound } from "../http/errors.js";
import { validate } from "../http/validate.js";
import type { PaymentService } from "../payments/service.js";
import { priceItems } from "./pricing.js";
import { createOrder, findOrder, listOrdersOf } from "./repository.js";

const subCities = [
  "Addis Ketema", "Akaky Kaliti", "Arada", "Bole", "Gullele", "Kirkos",
  "Kolfe Keranio", "Lemi Kura", "Lideta", "Nifas Silk-Lafto", "Yeka",
] as const;

const items = z
  .array(z.object({ productId: z.int().positive(), quantity: z.int().min(1).max(20) }))
  .min(1, "The cart is empty.")
  .max(50, "An order can hold at most 50 different products.")
  .refine((list) => new Set(list.map(({ productId }) => productId)).size === list.length, "Each product may appear once.")
  // A fixed order means the same cart always gives the same request hash.
  .transform((list) => list.toSorted((a, b) => a.productId - b.productId));

export const contact = z.object({
  name: z.string().trim().min(2, "Enter the name of the person who receives the order.").max(100),
  phone: z.string().trim().regex(/^0[79]\d{8}$/, "Enter 10 digits that start with 09 or 07."),
  subCity: z.enum(subCities, "Choose a sub-city."),
  addressLine: z.string().trim().min(5, "Enter a street, building or landmark.").max(200),
});

const newOrder = z.object({ items, contact, expectedTotalMinor: z.int().positive() });

export const idempotencyKey = z.object({
  "idempotency-key": z.string("Send an Idempotency-Key header.").regex(/^[\w-]{16,64}$/, "Use 16 to 64 letters, digits or dashes."),
});

const listQuery = z.object({
  before: z.coerce.number().int().min(1).max(2_147_483_647).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

const orderId = z.object({ id: z.uuid() });

export const orderLimit = (userId: number) => ({ key: `order:${userId}`, max: 30, seconds: 10 * 60 });

export function cartRoutes(pool: Pool): Router {
  const router = Router();
  // POST because a cart does not fit in an address. It changes nothing.
  router.post("/quote", async (req, res) => {
    res.json(await priceItems(pool, validate(z.object({ items }), req.body).items));
  });
  return router;
}

export function orderRoutes(pool: Pool, cookie: SessionCookie, payments: PaymentService, holdMinutes: number): Router {
  const router = Router();
  router.use(requireUser(pool, cookie));

  router.post("/", async (req, res) => {
    const user = currentUser(res);
    const key = validate(idempotencyKey, req.headers)["idempotency-key"];
    const input = validate(newOrder, req.body);
    await enforceLimits(pool, res, [orderLimit(user.id)]);
    const { order, created } = await createOrder(pool, user.id, key, input, holdMinutes);
    res.status(created ? 201 : 200).json(order);
  });

  router.get("/", async (req, res) => {
    const { before, limit } = validate(listQuery, req.query);
    res.json(await listOrdersOf(pool, currentUser(res).id, before, limit));
  });

  router.get("/:id", async (req, res) => {
    const order = await findOrder(pool, validate(orderId, req.params).id, currentUser(res).id);
    if (!order) throw notFound("Order");
    res.json(order);
  });

  /** Opens a payment page, or returns the one that is already open. */
  router.post("/:id/payment", async (req, res) => {
    const user = currentUser(res);
    const order = await findOrder(pool, validate(orderId, req.params).id, user.id);
    if (!order) throw notFound("Order");
    res.json(await payments.start(order, user));
  });

  /** Asks Chapa what happened, then returns the order as it is now. */
  router.post("/:id/payment/check", async (req, res) => {
    const user = currentUser(res);
    const { id } = validate(orderId, req.params);
    if (!(await findOrder(pool, id, user.id))) throw notFound("Order");
    await payments.checkOrder(id);
    res.json(await findOrder(pool, id, user.id));
  });

  return router;
}

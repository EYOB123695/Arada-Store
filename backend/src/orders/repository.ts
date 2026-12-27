import { createHash } from "node:crypto";
import type { Db, Pool } from "../db/pool.js";
import { withTransaction } from "../db/pool.js";
import { ApiError } from "../http/errors.js";
import { holdStock } from "../stock/stock.js";
import { priceItems, type PricedItem, type RequestedItem } from "./pricing.js";

export type OrderStatus = "pending_payment" | "paid" | "expired" | "needs_refund";

export interface Order {
  id: string;
  number: number;
  status: OrderStatus;
  totalMinor: number;
  currency: "ETB";
  contact: Contact;
  items: { productId: number; slug: string; name: string; imageUrl: string; unitPriceMinor: number; quantity: number }[];
  createdAt: Date;
  /** Until when the stock is held for an unpaid order. */
  expiresAt: Date | null;
}

export interface Contact {
  name: string;
  phone: string;
  subCity: string;
  addressLine: string;
}

export interface NewOrder {
  items: RequestedItem[];
  contact: Contact;
  /** The total the shopper saw. If ours differs, we ask instead of charging something unexpected. */
  expectedTotalMinor: number;
}

/**
 * Creates an order once per key. A repeated request, even at the same moment, gets the first order back.
 */
export async function createOrder(
  pool: Pool,
  userId: number,
  key: string,
  input: NewOrder,
  holdMinutes: number,
): Promise<{ order: Order; created: boolean }> {
  const requestHash = createHash("sha256").update(JSON.stringify(input)).digest();

  const result = await withTransaction(pool, async (tx) => {
    const earlier = await findByKey(tx, userId, key, requestHash);
    if (earlier) return { id: earlier, created: false };

    const { items, totalMinor } = await priceItems(tx, input.items);
    const problems = items.filter(({ problem }) => problem);
    if (problems.length) throw itemsUnavailable(problems);
    if (totalMinor !== input.expectedTotalMinor) {
      throw new ApiError(409, "price_changed", "A price changed while you were shopping. Look at the new total first.", { totalMinor });
    }

    // If the same key is being inserted right now by another request, PostgreSQL makes this statement
    // wait until that one commits, and then inserts nothing.
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO orders (user_id, idempotency_key, request_hash, total_minor, contact_name, contact_phone, sub_city, address_line,
                           stock_state, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'held', now() + make_interval(mins => 1) * $9)
       ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING id`,
      [userId, key, requestHash, totalMinor, input.contact.name, input.contact.phone, input.contact.subCity, input.contact.addressLine, holdMinutes],
    );
    const id = inserted.rows[0]?.id;
    if (!id) return { id: (await findByKey(tx, userId, key, requestHash))!, created: false };

    await tx.query(
      `INSERT INTO order_items (order_id, product_id, product_name, unit_price_minor, quantity)
       SELECT $1, * FROM unnest($2::int[], $3::text[], $4::int[], $5::int[])`,
      [
        id,
        items.map((item) => item.productId),
        items.map((item) => item.name),
        items.map((item) => item.unitPriceMinor),
        items.map((item) => item.quantity),
      ],
    );
    if (!(await holdStock(tx, id))) {
      // Someone took the last piece after we looked. Throwing undoes the whole order.
      const { items: now } = await priceItems(tx, input.items);
      throw itemsUnavailable(now.filter(({ problem }) => problem));
    }
    return { id, created: true };
  });

  return { order: (await findOrder(pool, result.id, userId))!, created: result.created };
}

export function itemsUnavailable(items: PricedItem[]): ApiError {
  return new ApiError(
    409,
    "items_unavailable",
    "Some things in your cart are no longer available in this quantity.",
    items.map(({ productId, available, problem }) => ({ productId, available, problem })),
  );
}

async function findByKey(db: Db, userId: number, key: string, requestHash: Buffer): Promise<string | undefined> {
  const { rows } = await db.query<{ id: string; requestHash: Buffer }>(
    `SELECT id, request_hash AS "requestHash" FROM orders WHERE user_id = $1 AND idempotency_key = $2`,
    [userId, key],
  );
  const found = rows[0];
  if (found && !found.requestHash.equals(requestHash)) {
    throw new ApiError(422, "key_reused", "This idempotency key was already used for a different order.");
  }
  return found?.id;
}

/** Returns the order only to its owner. For anyone else it does not exist. */
export async function findOrder(db: Db, id: string, userId: number): Promise<Order | undefined> {
  const { rows } = await db.query<Order>(
    `SELECT o.id, o.number, o.status, o.total_minor AS "totalMinor", o.currency, o.created_at AS "createdAt",
            CASE WHEN o.status = 'pending_payment' THEN o.expires_at END AS "expiresAt",
            json_build_object('name', o.contact_name, 'phone', o.contact_phone,
                              'subCity', o.sub_city, 'addressLine', o.address_line) AS contact,
            (SELECT json_agg(json_build_object(
                      'productId', i.product_id, 'slug', p.slug, 'name', i.product_name, 'imageUrl', p.image_url,
                      'unitPriceMinor', i.unit_price_minor, 'quantity', i.quantity) ORDER BY i.product_id)
               FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = o.id) AS items
       FROM orders o WHERE o.id = $1 AND o.user_id = $2`,
    [id, userId],
  );
  return rows[0];
}

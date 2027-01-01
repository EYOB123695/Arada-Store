import pg from "pg";
import { withTransaction, type Db, type Pool } from "../db/pool.js";
import { ApiError, notFound } from "../http/errors.js";
import { log } from "../observability/log.js";
import { lockSale, type Sale } from "./repository.js";

export interface NewSale {
  /** Made by the browser, so a double click starts one sale. */
  id: string;
  productId: number;
  priceMinor: number;
  quantity: number;
  perCustomer: number;
  admitPerMinute: number;
  /** Left out: now. */
  startsAt?: Date | undefined;
  minutes: number;
}

/** What PostgreSQL says when an EXCLUDE rule is broken. */
const EXCLUSION_VIOLATION = "23P01";

export async function createSale(pool: Pool, sale: NewSale, actorId: number): Promise<void> {
  await withTransaction(pool, async (tx) => {
    // Locks the product, so a double click waits here and then finds the sale that the first click made.
    const { rows } = await tx.query<{ priceMinor: number; available: number }>(
      `SELECT price_minor AS "priceMinor", stock - reserved AS available FROM products WHERE id = $1 AND is_active FOR NO KEY UPDATE`,
      [sale.productId],
    );
    const { rowCount: known } = await tx.query("SELECT 1 FROM flash_sales WHERE id = $1", [sale.id]);
    if (known) return;
    const product = rows[0];
    if (!product) throw notFound("Product");
    if (sale.priceMinor >= product.priceMinor) throw new ApiError(409, "price_too_high", "The sale price must be lower than the normal price.");
    if (sale.quantity > product.available) {
      throw new ApiError(409, "not_enough_stock", `There are only ${product.available} pieces to sell. Add stock first, or offer fewer.`);
    }
    await tx.query(
      `INSERT INTO flash_sales (id, product_id, price_minor, quantity, per_customer, admit_per_minute, starts_at, ends_at, next_admission_at, created_by)
       SELECT $1, $2, $3, $4, $5, $6, start, start + make_interval(mins => $8), start, $9
         FROM (SELECT greatest(now(), $7::timestamptz) AS start) s`,
      [sale.id, sale.productId, sale.priceMinor, sale.quantity, sale.perCustomer, sale.admitPerMinute, sale.startsAt, sale.minutes, actorId],
    );
  }).catch((error: unknown) => {
    if (error instanceof pg.DatabaseError && error.code === EXCLUSION_VIOLATION) {
      throw new ApiError(409, "sale_overlaps", "This product already has a sale at that time.");
    }
    throw error;
  });
  log.info({ saleId: sale.id }, "flash sale created");
}

/** Stops a sale now. Orders that already hold a piece can still be paid. */
export async function endSale(pool: Pool, id: string): Promise<void> {
  await withTransaction(pool, async (tx) => {
    // Waits for orders that are being written, so none slips in afterwards.
    const { phase } = await lockSale(tx, id);
    if (phase !== "over") await tx.query("UPDATE flash_sales SET ended_at = now() WHERE id = $1", [id]);
  });
  log.info({ saleId: id }, "flash sale ended by hand");
}

export interface AdminSale extends Pick<Sale, "id" | "priceMinor" | "quantity" | "perCustomer" | "startsAt" | "endsAt" | "waiting"> {
  product: string;
  phase: "upcoming" | "live" | "over";
  admitPerMinute: number;
  paid: number;
  held: number;
  joined: number;
}

export async function listSales(db: Db): Promise<AdminSale[]> {
  const { rows } = await db.query<AdminSale>(
    `SELECT s.id, p.name AS product, s.price_minor AS "priceMinor", s.quantity, s.per_customer AS "perCustomer",
            s.admit_per_minute AS "admitPerMinute", s.starts_at AS "startsAt", coalesce(s.ended_at, s.ends_at) AS "endsAt",
            CASE WHEN s.ended_at IS NOT NULL OR s.ends_at <= now() THEN 'over' WHEN s.starts_at > now() THEN 'upcoming' ELSE 'live' END AS phase,
            s.last_place - s.admitted_through AS waiting, coalesce(o.paid, 0) AS paid, coalesce(o.held, 0) AS held,
            (SELECT count(*) FROM sale_tickets t WHERE t.sale_id = s.id) AS joined
       FROM flash_sales s JOIN products p ON p.id = s.product_id
       LEFT JOIN LATERAL (
         SELECT sum(i.quantity) FILTER (WHERE o.stock_state = 'sold') AS paid, sum(i.quantity) FILTER (WHERE o.stock_state = 'held') AS held
           FROM orders o JOIN order_items i ON i.order_id = o.id WHERE o.sale_id = s.id
       ) o ON true
      ORDER BY s.starts_at DESC LIMIT 30`,
  );
  return rows;
}

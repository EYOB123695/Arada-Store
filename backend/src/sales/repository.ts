import type { Db } from "../db/pool.js";
import { ApiError, notFound } from "../http/errors.js";

/** sold_out means every piece is paid for. While some are only on hold, one may still come back, so the sale stays live. */
export type SalePhase = "upcoming" | "live" | "sold_out" | "over";

export interface Sale {
  id: string;
  product: { id: number; slug: string; name: string; imageUrl: string; imageAlt: string; priceMinor: number };
  priceMinor: number;
  quantity: number;
  perCustomer: number;
  startsAt: Date;
  endsAt: Date;
  phase: SalePhase;
  /** Pieces that nobody has ordered yet. */
  left: number;
  /** People who have not had their turn yet. */
  waiting: number;
  /** Everyone up to this place had a turn. */
  admittedThrough: number;
  admitPerMinute: number;
}

// Normal orders can buy the same product, so the shelf can be empty before the sale is.
const LEFT = `greatest(0, least(s.quantity - s.taken, CASE WHEN p.is_active THEN p.stock - p.reserved ELSE 0 END))`;
const IS_OVER = `(s.ended_at IS NOT NULL OR s.ends_at <= now())`;
const PHASE = `
  CASE WHEN ${IS_OVER} THEN 'over'
       WHEN s.starts_at > now() THEN 'upcoming'
       WHEN ${LEFT} = 0 AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.sale_id = s.id AND o.stock_state = 'held') THEN 'sold_out'
       ELSE 'live' END`;
const SALE_COLUMNS = `
  s.id, json_build_object('id', p.id, 'slug', p.slug, 'name', p.name, 'imageUrl', p.image_url, 'imageAlt', p.image_alt,
                          'priceMinor', p.price_minor) AS product,
  s.price_minor AS "priceMinor", s.quantity, s.per_customer AS "perCustomer", s.starts_at AS "startsAt",
  coalesce(s.ended_at, s.ends_at) AS "endsAt", ${PHASE} AS phase, ${LEFT} AS left,
  s.last_place - s.admitted_through AS waiting, s.admitted_through AS "admittedThrough", s.admit_per_minute AS "admitPerMinute"`;

export async function findSale(db: Db, id: string): Promise<Sale | undefined> {
  const { rows } = await db.query<Sale>(
    `SELECT ${SALE_COLUMNS} FROM flash_sales s JOIN products p ON p.id = s.product_id WHERE s.id = $1`,
    [id],
  );
  return rows[0];
}

/** Sales that run now or start within a week, for the shop. */
export async function listOpenSales(db: Db): Promise<Sale[]> {
  const { rows } = await db.query<Sale>(
    `SELECT ${SALE_COLUMNS} FROM flash_sales s JOIN products p ON p.id = s.product_id
      WHERE NOT ${IS_OVER} AND s.starts_at < now() + interval '7 days' AND p.is_active
      ORDER BY s.starts_at LIMIT 20`,
  );
  return rows;
}

export const saleNotOpen = (phase: Exclude<SalePhase, "live">): ApiError =>
  ({
    upcoming: new ApiError(409, "sale_not_started", "The sale has not started yet."),
    sold_out: new ApiError(409, "sale_sold_out", "Every piece of this sale is sold."),
    over: new ApiError(409, "sale_over", "This sale is over."),
  })[phase];

/**
 * Locks a sale until the transaction ends. Every change of the queue or of the pieces starts here, so
 * they happen one after the other. Everyone takes locks in the order: order, sale, products. See stock/stock.ts.
 */
export async function lockSale(tx: Db, id: string): Promise<Sale> {
  // NO KEY UPDATE, because new orders and tickets that point to the sale hold a weaker lock on it.
  await tx.query("SELECT 1 FROM flash_sales WHERE id = $1 FOR NO KEY UPDATE", [id]);
  // A second statement on purpose: the first may have waited, and its own view of the other tables would be old.
  const sale = await findSale(tx, id);
  if (!sale) throw notFound("Sale");
  return sale;
}

export async function lockLiveSale(tx: Db, id: string): Promise<Sale> {
  const sale = await lockSale(tx, id);
  if (sale.phase !== "live") throw saleNotOpen(sale.phase);
  return sale;
}

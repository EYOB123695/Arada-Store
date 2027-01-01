import type { Db } from "../db/pool.js";

/**
 * Counts the pieces that sale orders take. Only stock/stock.ts calls these functions, so a sale order goes
 * through the same steps as any other order: hold, sell, release.
 */

interface SaleOrder {
  saleId: string;
  userId: number;
  quantity: number;
}

/** Locks the sale that an order belongs to. Returns undefined, and costs one small query, for a normal order. */
export async function lockSaleOfOrder(tx: Db, orderId: string): Promise<SaleOrder | undefined> {
  const { rows } = await tx.query<SaleOrder>(
    `SELECT o.sale_id AS "saleId", o.user_id AS "userId", i.quantity
       FROM orders o JOIN flash_sales s ON s.id = o.sale_id JOIN order_items i ON i.order_id = o.id
      WHERE o.id = $1 FOR NO KEY UPDATE OF s`,
    [orderId],
  );
  return rows[0];
}

/** How many pieces of a sale someone holds or has bought. Orders that ended without a payment do not count. */
export async function piecesOf(db: Db, saleId: string, userId: number, exceptOrderId?: string): Promise<number> {
  const { rows } = await db.query<{ pieces: number }>(
    `SELECT coalesce(sum(i.quantity), 0) AS pieces FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE o.sale_id = $1 AND o.user_id = $2 AND o.stock_state IN ('held', 'sold') AND o.id IS DISTINCT FROM $3`,
    [saleId, userId, exceptOrderId],
  );
  return rows[0]!.pieces;
}

/** Says why an order cannot have its pieces, or null when it can. The sale must be locked. */
export async function saleProblem(tx: Db, orderId: string, { saleId, userId, quantity }: SaleOrder): Promise<null | "sold_out" | "over_limit"> {
  const { rows } = await tx.query<{ left: number; perCustomer: number }>(
    `SELECT quantity - taken AS left, per_customer AS "perCustomer" FROM flash_sales WHERE id = $1`,
    [saleId],
  );
  const { left, perCustomer } = rows[0]!;
  // Also true for an old order that is paid late: meanwhile the same person may have bought again.
  if ((await piecesOf(tx, saleId, userId, orderId)) + quantity > perCustomer) return "over_limit";
  return left < quantity ? "sold_out" : null;
}

/** Use a minus to give pieces back. */
export async function takePieces(tx: Db, saleId: string, pieces: number): Promise<void> {
  await tx.query("UPDATE flash_sales SET taken = taken + $2 WHERE id = $1", [saleId, pieces]);
}

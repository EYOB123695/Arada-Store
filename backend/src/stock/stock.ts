import type { Db } from "../db/pool.js";
import { lockSaleOfOrder, saleProblem, takePieces } from "../sales/pieces.js";

/**
 * Moves the pieces of an order. Only orders/state.ts and the creation of an order call these functions.
 * They must run inside a transaction that already holds the order row.
 * Everyone takes locks in the same order: first the order, then its flash sale if it has one, then products by rising id,
 * so two transactions can never wait for each other in a circle (deadlock).
 */

/** Promises the pieces of an order. Returns false, and changes nothing, when any of them is short. */
export async function holdStock(tx: Db, orderId: string): Promise<boolean> {
  const inSale = await lockSaleOfOrder(tx, orderId);
  await lockProducts(tx, orderId);
  // The rows are locked, so nobody can take a piece between this check and the update below.
  const short = await tx.query(
    `SELECT 1 FROM order_items i JOIN products p ON p.id = i.product_id
      WHERE i.order_id = $1 AND (NOT p.is_active OR p.stock - p.reserved < i.quantity) LIMIT 1`,
    [orderId],
  );
  if (short.rowCount) return false;
  if (inSale) {
    if (await saleProblem(tx, orderId, inSale)) return false;
    await takePieces(tx, inSale.saleId, inSale.quantity);
  }
  await tx.query(
    `UPDATE products p SET reserved = p.reserved + i.quantity
       FROM order_items i WHERE i.order_id = $1 AND p.id = i.product_id`,
    [orderId],
  );
  return true;
}

/** Puts promised pieces back on the shelf. */
export async function releaseStock(tx: Db, orderId: string): Promise<void> {
  const inSale = await lockSaleOfOrder(tx, orderId);
  if (inSale) await takePieces(tx, inSale.saleId, -inSale.quantity);
  await lockProducts(tx, orderId);
  await tx.query(
    `UPDATE products p SET reserved = p.reserved - i.quantity
       FROM order_items i WHERE i.order_id = $1 AND p.id = i.product_id`,
    [orderId],
  );
}

/** The promise was paid for: the pieces leave our stock. */
export async function sellStock(tx: Db, orderId: string): Promise<void> {
  await lockProducts(tx, orderId);
  await tx.query(
    `UPDATE products p SET stock = p.stock - i.quantity, reserved = p.reserved - i.quantity
       FROM order_items i WHERE i.order_id = $1 AND p.id = i.product_id`,
    [orderId],
  );
}

/**
 * NO KEY UPDATE and not plain FOR UPDATE: saving order_items already took a KEY SHARE lock on each
 * product through the foreign key. FOR UPDATE would clash with that lock of every other buyer, and
 * buyers of the same product would deadlock. We only change counters, so the weaker lock is enough.
 */
async function lockProducts(tx: Db, orderId: string): Promise<void> {
  await tx.query(
    `SELECT id FROM products WHERE id IN (SELECT product_id FROM order_items WHERE order_id = $1)
      ORDER BY id FOR NO KEY UPDATE`,
    [orderId],
  );
}

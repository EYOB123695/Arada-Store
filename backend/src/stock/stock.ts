import type { Db } from "../db/pool.js";

/**
 * All functions here must run inside a transaction that already holds the order row.
 * Everyone takes locks in the same order, first the order and then products by rising id,
 * so two transactions can never wait for each other in a circle (deadlock).
 */

/** Promises the pieces of an order. Returns false, and changes nothing, when any of them is short. */
export async function holdStock(tx: Db, orderId: string): Promise<boolean> {
  await lockProducts(tx, orderId);
  // The rows are locked, so nobody can take a piece between this check and the update below.
  const short = await tx.query(
    `SELECT 1 FROM order_items i JOIN products p ON p.id = i.product_id
      WHERE i.order_id = $1 AND (NOT p.is_active OR p.stock - p.reserved < i.quantity) LIMIT 1`,
    [orderId],
  );
  if (short.rowCount) return false;
  await tx.query(
    `UPDATE products p SET reserved = p.reserved + i.quantity
       FROM order_items i WHERE i.order_id = $1 AND p.id = i.product_id`,
    [orderId],
  );
  await tx.query("UPDATE orders SET stock_state = 'held', updated_at = now() WHERE id = $1", [orderId]);
  return true;
}

/** Puts promised pieces back on the shelf and gives the order its new status. */
export async function releaseStock(tx: Db, orderId: string, status: "expired"): Promise<void> {
  await lockProducts(tx, orderId);
  await tx.query(
    `UPDATE products p SET reserved = p.reserved - i.quantity
       FROM order_items i WHERE i.order_id = $1 AND p.id = i.product_id`,
    [orderId],
  );
  // Status and stock state change in one statement, because the database refuses an unpaid order without stock.
  await tx.query("UPDATE orders SET stock_state = 'released', status = $2, updated_at = now() WHERE id = $1", [orderId, status]);
}

/** The promise was paid for: the pieces leave our stock and the order is paid. */
export async function sellStock(tx: Db, orderId: string): Promise<void> {
  await lockProducts(tx, orderId);
  await tx.query(
    `UPDATE products p SET stock = p.stock - i.quantity, reserved = p.reserved - i.quantity
       FROM order_items i WHERE i.order_id = $1 AND p.id = i.product_id`,
    [orderId],
  );
  await tx.query("UPDATE orders SET stock_state = 'sold', status = 'paid', updated_at = now() WHERE id = $1", [orderId]);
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

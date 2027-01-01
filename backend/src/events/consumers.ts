import type { Db } from "../db/pool.js";
import type { OrderStatus } from "../orders/state.js";

export type ConsumerName = "receipts" | "packing";

/** Which changes of an order each consumer wants to hear about. */
export const subscriptions: Record<ConsumerName, readonly OrderStatus[]> = {
  receipts: ["paid"],
  packing: ["paid", "packed", "refunded"],
};

/**
 * Does the work for one event, inside a transaction. The same event can come twice, and an older one can come
 * after a newer one. Both must end in the same result.
 */
export type Consumer = (tx: Db, event: { eventId: number; orderId: string }) => Promise<void>;

export const consumers: Record<ConsumerName, Consumer> = {
  /** Writes the receipt. Its number is shown on the order page. */
  async receipts(tx, { eventId, orderId }) {
    // An order has one receipt, because order_id is the primary key. The second time, this does nothing.
    await tx.query(
      `INSERT INTO receipts (order_id, total_minor, lines, paid_at)
       SELECT o.id, o.total_minor,
              (SELECT json_agg(json_build_object('name', i.product_name, 'quantity', i.quantity, 'unitPriceMinor', i.unit_price_minor) ORDER BY i.product_id)
                 FROM order_items i WHERE i.order_id = o.id),
              (SELECT created_at FROM order_events WHERE id = $2)
         FROM orders o WHERE o.id = $1 AND NOT EXISTS (SELECT 1 FROM receipts r WHERE r.order_id = o.id)
       ON CONFLICT (order_id) DO NOTHING`,
      [orderId, eventId],
    );
  },

  /** Keeps the packing task of an order right. */
  async packing(tx, { orderId }) {
    // The lock makes a second worker with another event of this order wait until this one is done.
    await tx.query("SELECT 1 FROM orders WHERE id = $1 FOR NO KEY UPDATE", [orderId]);
    // Works the state out from the whole history, not from the one event. So it does not matter in which order
    // or how late the events come. An order that was never paid gets no task.
    await tx.query(
      `INSERT INTO packing_tasks AS t (order_id, state)
       SELECT order_id, CASE WHEN bool_or(status = 'packed') THEN 'packed' WHEN bool_or(status = 'refunded') THEN 'cancelled' ELSE 'open' END
         FROM order_events WHERE order_id = $1 GROUP BY order_id HAVING bool_or(status = 'paid')
       ON CONFLICT (order_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now() WHERE t.state <> EXCLUDED.state`,
      [orderId],
    );
  },
};

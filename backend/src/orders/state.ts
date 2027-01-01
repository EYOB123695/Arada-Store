import type { Db } from "../db/pool.js";
import { publish } from "../events/queue.js";
import { log } from "../observability/log.js";
import { holdStock, releaseStock, sellStock } from "../stock/stock.js";

export type OrderStatus = "pending_payment" | "payment_failed" | "expired" | "paid" | "packed" | "shipped" | "delivered" | "needs_refund" | "refunded";

/** Every allowed step. Anything that is not listed here cannot happen. */
const allowed: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_payment: ["paid", "payment_failed", "expired", "needs_refund"],
  // Trying again, or a payment that arrives after we gave up on it.
  payment_failed: ["pending_payment", "paid", "needs_refund"],
  expired: ["paid", "needs_refund"],
  paid: ["packed", "refunded"],
  packed: ["shipped", "refunded"],
  shipped: ["delivered", "refunded"],
  delivered: ["refunded"],
  needs_refund: ["refunded"],
  refunded: [],
};

export const canMove = (from: OrderStatus, to: OrderStatus): boolean => allowed[from].includes(to);

/** Reads an order's status and keeps others from changing it until the transaction ends. */
export async function lockOrder(tx: Db, orderId: string): Promise<OrderStatus> {
  const { rows } = await tx.query<{ status: OrderStatus }>("SELECT status FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
  if (!rows[0]) throw new Error(`Order ${orderId} does not exist`);
  return rows[0].status;
}

export interface MoveOptions {
  /** How long the stock is held when an order waits for a new payment. */
  holdMinutes?: number;
  /** The person who did it. Left out when the shop itself did it. */
  actorId?: number | undefined;
  note?: string | undefined;
}

/**
 * The only place that changes an order's status. It moves the stock and writes the history in the same transaction.
 * Returns false, and changes nothing, when the step needs stock that is no longer there.
 */
export async function moveOrder(tx: Db, orderId: string, to: OrderStatus, options: MoveOptions = {}): Promise<boolean> {
  const from = await lockOrder(tx, orderId);
  if (!canMove(from, to)) throw new Error(`Order ${orderId} cannot go from ${from} to ${to}`);
  const holdsStock = from === "pending_payment";

  if (to === "paid") {
    if (!holdsStock && !(await holdStock(tx, orderId))) return false;
    await sellStock(tx, orderId);
    await save(tx, orderId, to, "sold");
  } else if (to === "pending_payment") {
    if (!(await holdStock(tx, orderId))) return false;
    await save(tx, orderId, to, "held", options.holdMinutes);
  } else if (holdsStock) {
    await releaseStock(tx, orderId);
    await save(tx, orderId, to, "released");
  } else {
    await save(tx, orderId, to);
  }
  await addEvent(tx, orderId, to, options);
  // Written before the transaction is saved. If saving fails, an error line with the same request id follows.
  log.info({ orderId, from, to }, "order moves");
  return true;
}

/** Status and stock state change in one statement, because the database refuses an unpaid order without stock. */
async function save(tx: Db, orderId: string, status: OrderStatus, stockState?: string, holdMinutes?: number): Promise<void> {
  await tx.query(
    `UPDATE orders SET status = $2, stock_state = coalesce($3, stock_state), updated_at = now(),
            expires_at = coalesce(now() + make_interval(mins => 1) * $4, expires_at)
      WHERE id = $1`,
    [orderId, status, stockState, holdMinutes],
  );
}

/** Writes the step into the history, and into the outbox for everyone who must react to it. See events/queue.ts. */
export async function addEvent(tx: Db, orderId: string, status: OrderStatus, { actorId, note }: MoveOptions = {}): Promise<void> {
  const { rows } = await tx.query<{ id: number }>(
    "INSERT INTO order_events (order_id, status, actor_id, note) VALUES ($1, $2, $3, $4) RETURNING id",
    [orderId, status, actorId, note],
  );
  await publish(tx, rows[0]!.id, status);
}

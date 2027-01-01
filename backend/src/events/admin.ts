import type { Db } from "../db/pool.js";
import { ApiError, notFound } from "../http/errors.js";
import { log } from "../observability/log.js";
import type { OrderStatus } from "../orders/state.js";

export interface DeadDelivery {
  id: number;
  consumer: string;
  status: OrderStatus;
  orderId: string;
  orderNumber: number;
  attempts: number;
  reason: string | null;
  createdAt: Date;
}

export async function listDeadDeliveries(db: Db): Promise<DeadDelivery[]> {
  const { rows } = await db.query<DeadDelivery>(
    `SELECT d.id, d.consumer, e.status, o.id AS "orderId", o.number AS "orderNumber", d.attempts, d.last_error AS reason, d.created_at AS "createdAt"
       FROM event_deliveries d JOIN order_events e ON e.id = d.event_id JOIN orders o ON o.id = e.order_id
      WHERE d.state = 'dead' ORDER BY d.id LIMIT 100`,
  );
  return rows;
}

export async function countDeliveries(db: Db): Promise<{ waiting: number; dead: number }> {
  const { rows } = await db.query<{ waiting: number; dead: number }>(
    `SELECT (SELECT count(*) FROM event_deliveries WHERE state = 'waiting') AS waiting,
            (SELECT count(*) FROM event_deliveries WHERE state = 'dead') AS dead`,
  );
  return rows[0]!;
}

/** Gives a dead delivery a fresh set of tries. */
export async function retryDelivery(db: Db, id: number): Promise<void> {
  const { rowCount } = await db.query(
    "UPDATE event_deliveries SET state = 'waiting', attempts = 0, next_try_at = now() WHERE id = $1 AND state = 'dead'",
    [id],
  );
  if (rowCount) return void log.info({ deliveryId: id }, "dead event is tried again");
  const { rowCount: exists } = await db.query("SELECT 1 FROM event_deliveries WHERE id = $1", [id]);
  if (!exists) throw notFound("Event");
  // A double click, or a colleague was faster.
  throw new ApiError(409, "not_dead", "Someone already started this again.");
}

import type { Db, Pool } from "../db/pool.js";
import { log } from "../observability/log.js";
import type { OrderStatus } from "../orders/state.js";
import { subscriptions, type ConsumerName } from "./consumers.js";

/** One event for one consumer. */
export interface Delivery {
  id: number;
  eventId: number;
  consumer: ConsumerName;
  orderId: string;
  status: OrderStatus;
  /** 1 for the first try. */
  attempt: number;
}

/**
 * All that the workers know about a queue. AWS SQS works the same way: a received message is hidden for a
 * while and comes back when nobody confirms it. So an SqsQueue could replace PostgresQueue here. publish()
 * below would stay, because only the database can save the event together with the order.
 */
export interface EventQueue {
  /** Takes deliveries and hides them from other workers for a while. */
  receive(max: number): Promise<Delivery[]>;
  done(delivery: Delivery): Promise<void>;
  /** Plans the next try. Returns "dead" when there will be none. */
  failed(delivery: Delivery, reason: string): Promise<"waiting" | "dead">;
}

/** Writes down who must hear about an event. Must run in the transaction that changes the order. */
export async function publish(tx: Db, eventId: number, status: OrderStatus): Promise<void> {
  const consumers = (Object.keys(subscriptions) as ConsumerName[]).filter((name) => subscriptions[name].includes(status));
  if (!consumers.length) return;
  await tx.query("INSERT INTO event_deliveries (event_id, consumer) SELECT $1, unnest($2::text[])", [eventId, consumers]);
}

/** infra/monitoring.tf counts this text in the logs. */
export const GIVEN_UP = "event failed too often, a person must look at it";
const WORKER_STOPPED = "The worker stopped in the middle of its work.";

export class PostgresQueue implements EventQueue {
  private readonly hideSeconds: number;
  private readonly maxAttempts: number;
  private readonly firstWaitSeconds: number;

  constructor(
    private readonly pool: Pool,
    { hideSeconds = 60, maxAttempts = 8, firstWaitSeconds = 5 }: { hideSeconds?: number; maxAttempts?: number; firstWaitSeconds?: number } = {},
  ) {
    this.hideSeconds = hideSeconds;
    this.maxAttempts = maxAttempts;
    this.firstWaitSeconds = firstWaitSeconds;
  }

  async receive(max: number): Promise<Delivery[]> {
    // SKIP LOCKED: several workers take different rows instead of waiting for each other.
    // The try is counted before the work starts. So an event that kills its worker each time also ends up dead.
    const { rows } = await this.pool.query<Delivery & { state: string }>(
      `WITH next AS (
         SELECT id FROM event_deliveries WHERE state = 'waiting' AND next_try_at <= now()
          ORDER BY next_try_at, id LIMIT $1 FOR UPDATE SKIP LOCKED
       )
       UPDATE event_deliveries d
          SET state = CASE WHEN d.attempts >= $3 THEN 'dead' ELSE 'waiting' END,
              last_error = CASE WHEN d.attempts >= $3 THEN $4 ELSE d.last_error END,
              attempts = CASE WHEN d.attempts >= $3 THEN d.attempts ELSE d.attempts + 1 END,
              next_try_at = now() + make_interval(secs => $2)
         FROM next, order_events e
        WHERE d.id = next.id AND e.id = d.event_id
        RETURNING d.id, d.event_id AS "eventId", d.consumer, e.order_id AS "orderId", e.status, d.attempts AS attempt, d.state`,
      [max, this.hideSeconds, this.maxAttempts, WORKER_STOPPED],
    );
    for (const { id, consumer, orderId, state } of rows) {
      if (state === "dead") log.error({ deliveryId: id, consumer, orderId, err: new Error(WORKER_STOPPED) }, GIVEN_UP);
    }
    return rows
      .filter(({ state }) => state === "waiting")
      .map(({ id, eventId, consumer, orderId, status, attempt }) => ({ id, eventId, consumer, orderId, status, attempt }))
      .toSorted((a, b) => a.id - b.id);
  }

  // Both check the number of the try. A worker that was too slow, and whose work someone else has taken over, changes nothing.
  async done({ id, attempt }: Delivery): Promise<void> {
    await this.pool.query(
      "UPDATE event_deliveries SET state = 'done', finished_at = now(), last_error = NULL WHERE id = $1 AND attempts = $2 AND state = 'waiting'",
      [id, attempt],
    );
  }

  async failed({ id, attempt }: Delivery, reason: string): Promise<"waiting" | "dead"> {
    const isLast = attempt >= this.maxAttempts;
    // 5, 10, 20… seconds, at most an hour. A little random, so that many failures do not all come back together.
    const wait = Math.min(3600, this.firstWaitSeconds * 2 ** (attempt - 1)) * (0.8 + Math.random() * 0.4);
    await this.pool.query(
      `UPDATE event_deliveries SET state = $3, last_error = $4, next_try_at = now() + make_interval(secs => $5)
        WHERE id = $1 AND attempts = $2 AND state = 'waiting'`,
      [id, attempt, isLast ? "dead" : "waiting", reason.slice(0, 500), wait],
    );
    return isLast ? "dead" : "waiting";
  }
}

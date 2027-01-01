import { withTransaction, type Pool } from "../db/pool.js";
import { log } from "../observability/log.js";
import { deliverySeconds } from "../observability/metrics.js";
import { consumers } from "./consumers.js";
import { GIVEN_UP, PostgresQueue, type Delivery, type EventQueue } from "./queue.js";

const BATCH = 10;
/** Then the job ends its round, so that a server can stop cleanly in the middle of a long backlog. */
const MAX_PER_ROUND = 1_000;

/** Handles the order events that are due. Returns how many it took. Safe to run on many servers at once. */
export async function deliverEvents(pool: Pool, queue: EventQueue = new PostgresQueue(pool), handlers = consumers): Promise<number> {
  let taken = 0;
  while (taken < MAX_PER_ROUND) {
    const batch = await queue.receive(BATCH);
    for (const delivery of batch) await deliver(pool, queue, handlers, delivery);
    taken += batch.length;
    if (batch.length < BATCH) break;
  }
  return taken;
}

/**
 * First the work, then the confirmation, in two steps on purpose. Any queue outside the database can only do it
 * this way. If the worker dies in between, the event comes again, and the consumer must notice that the work is done.
 */
async function deliver(pool: Pool, queue: EventQueue, handlers: typeof consumers, delivery: Delivery): Promise<void> {
  const { id, consumer, eventId, orderId, status, attempt } = delivery;
  const about = { deliveryId: id, consumer, eventId, orderId, status, attempt };
  const stop = deliverySeconds.startTimer({ consumer });
  try {
    // The name comes from the database. An older server may not know a consumer that a newer one added.
    if (!Object.hasOwn(handlers, consumer)) throw new Error(`There is no consumer called ${consumer}`);
    await withTransaction(pool, (tx) => handlers[consumer](tx, delivery));
    await queue.done(delivery);
    stop({ result: "done" });
    log.info(about, "event handled");
  } catch (error) {
    const state = await queue.failed(delivery, error instanceof Error ? error.message : String(error));
    stop({ result: state === "dead" ? "dead" : "retry" });
    if (state === "dead") log.error({ err: error, ...about }, GIVEN_UP);
    else log.warn({ err: error, ...about }, "event failed and will be tried again");
  }
}

/** Finished deliveries are only kept to look things up. The history of the order stays. */
export async function deleteOldDeliveries(pool: Pool): Promise<void> {
  await pool.query("DELETE FROM event_deliveries WHERE state = 'done' AND finished_at < now() - interval '30 days'");
}

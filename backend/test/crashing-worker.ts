/**
 * A real worker in its own process, for events.test.ts. It can be killed at an exact point:
 *   CRASH=before  after taking an event, before its work is saved
 *   CRASH=during  in the middle of the database transaction
 *   CRASH=after   after the work is saved, before the queue hears about it
 * Without CRASH it works until someone kills it, and tells its parent each time it has taken events.
 */
import { consumers, type Consumer, type ConsumerName } from "../src/events/consumers.js";
import { PostgresQueue } from "../src/events/queue.js";
import { deliverEvents } from "../src/events/worker.js";
import { createTestPool } from "./helpers.js";

const crash = process.env.CRASH;
const pool = createTestPool(3);
const die = () => process.kill(process.pid, "SIGKILL");
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Queue extends PostgresQueue {
  override async receive(max: number) {
    const batch = await super.receive(max);
    if (batch.length) process.send?.("busy");
    return batch;
  }
  override async done(...args: Parameters<PostgresQueue["done"]>) {
    if (crash === "after") die();
    // Long enough for a kill from outside to land here often.
    await pause(5);
    await super.done(...args);
  }
}

const wrap = (consumer: Consumer): Consumer => async (tx, event) => {
  if (crash === "before") die();
  await pause(5);
  await consumer(tx, event);
  if (crash === "during") die();
  await pause(5);
};
const handlers = Object.fromEntries(Object.entries(consumers).map(([name, consumer]) => [name, wrap(consumer)])) as Record<ConsumerName, Consumer>;

const queue = new Queue(pool, { hideSeconds: 1, maxAttempts: 100 });
for (;;) if (!(await deliverEvents(pool, queue, handlers))) await pause(50);

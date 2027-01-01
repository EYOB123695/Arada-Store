import { spawn, type ChildProcess } from "node:child_process";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { withTransaction } from "../src/db/pool.js";
import { consumers } from "../src/events/consumers.js";
import { PostgresQueue } from "../src/events/queue.js";
import { deleteOldDeliveries, deliverEvents } from "../src/events/worker.js";
import { createOrder } from "../src/orders/repository.js";
import { moveOrder, type OrderStatus } from "../src/orders/state.js";
import { contact, createShopper, createTestApp, createTestPool, resetDatabase, testConfig, testDatabaseUrl } from "./helpers.js";

const pool = createTestPool(20);
const { app } = createTestApp(pool);
const api = request(app);
let shopper: { id: number; cookie: string };
let productId: number;

beforeEach(async () => {
  await resetDatabase(pool);
  shopper = await createShopper(pool);
  productId = (await pool.query<{ id: number }>("UPDATE products SET stock = 1000 WHERE slug = 'plain-white-mug' RETURNING id")).rows[0]!.id;
});
afterAll(() => pool.end());

async function placeOrder(): Promise<string> {
  const input = { items: [{ productId, quantity: 2 }], contact, expectedTotalMinor: 64_000 };
  return (await createOrder(pool, shopper.id, crypto.randomUUID(), input, 30)).order.id;
}
const move = (id: string, to: OrderStatus) => withTransaction(pool, (tx) => moveOrder(tx, id, to));
async function paidOrder(): Promise<string> {
  const id = await placeOrder();
  await move(id, "paid");
  return id;
}
const rowsOf = async (sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows;
const deliveries = () => rowsOf("SELECT consumer, state, attempts FROM event_deliveries ORDER BY id");
const count = async (sql: string) => (await rowsOf(`SELECT count(*) AS n FROM ${sql}`))[0].n as number;
/** Instead of waiting for the next try. */
const makeDue = () => pool.query("UPDATE event_deliveries SET next_try_at = now() WHERE state = 'waiting'");

describe("the outbox", () => {
  it("writes an event for each interested consumer together with the order", async () => {
    await paidOrder();
    expect(await deliveries()).toEqual([
      { consumer: "receipts", state: "waiting", attempts: 0 },
      { consumer: "packing", state: "waiting", attempts: 0 },
    ]);
  });

  it("writes nothing when the change of the order is undone", async () => {
    const id = await placeOrder();
    await expect(
      withTransaction(pool, async (tx) => {
        await moveOrder(tx, id, "paid");
        throw new Error("something later goes wrong");
      }),
    ).rejects.toThrow(/goes wrong/);
    expect(await count("event_deliveries")).toBe(0);
    expect((await rowsOf("SELECT status FROM orders"))[0].status).toBe("pending_payment");
  });
});

describe("the consumers", () => {
  it("write a receipt and a packing task, and show them to the right people", async () => {
    const id = await paidOrder();
    const mine = () => api.get(`/api/orders/${id}`).set("Cookie", shopper.cookie).expect(200);
    expect((await mine()).body.receiptNumber).toBeNull();
    expect(await deliverEvents(pool)).toBe(2);
    expect((await mine()).body.receiptNumber).toBe(5001);
    expect((await mine()).body).not.toHaveProperty("packing");
    expect(await rowsOf("SELECT total_minor, lines FROM receipts")).toEqual([
      { total_minor: 64_000, lines: [{ name: "Plain white mug", quantity: 2, unitPriceMinor: 32_000 }] },
    ]);
    expect(await rowsOf("SELECT state FROM packing_tasks")).toEqual([{ state: "open" }]);
    expect(await deliverEvents(pool)).toBe(0);
  });

  it("change nothing when the same event comes again", async () => {
    await paidOrder();
    await deliverEvents(pool);
    const before = [await rowsOf("SELECT * FROM receipts"), await rowsOf("SELECT * FROM packing_tasks")];
    await pool.query("UPDATE event_deliveries SET state = 'waiting', next_try_at = now()");
    expect(await deliverEvents(pool)).toBe(2);
    expect([await rowsOf("SELECT * FROM receipts"), await rowsOf("SELECT * FROM packing_tasks")]).toEqual(before);
  });

  it.each([
    { steps: ["packed"], end: "packed" },
    { steps: ["packed", "shipped", "delivered", "refunded"], end: "packed" },
    { steps: ["refunded"], end: "cancelled" },
  ].flatMap((way) => [{ ...way, late: true }, { ...way, late: false }]) as { steps: OrderStatus[]; end: string; late: boolean }[])("end the same whatever the order of the events: $steps, worker late: $late", async ({ steps, end, late }) => {
    const id = await paidOrder();
    if (!late) await deliverEvents(pool);
    for (const step of steps) await move(id, step);
    await deliverEvents(pool);
    expect(await rowsOf("SELECT state FROM packing_tasks")).toEqual([{ state: end }]);

    // Once more, all at the same time and backwards.
    const events = await rowsOf(`SELECT d.event_id AS "eventId" FROM event_deliveries d WHERE consumer = 'packing' ORDER BY id DESC`);
    await Promise.all(events.map(({ eventId }) => withTransaction(pool, (tx) => consumers.packing(tx, { eventId, orderId: id }))));
    expect(await rowsOf("SELECT state FROM packing_tasks")).toEqual([{ state: end }]);
  });
});

describe("failures", () => {
  const broken = { ...consumers, receipts: () => Promise.reject(new Error("the printer is on fire")) };

  it("wait longer after each try, end up dead, and do not stop the other consumer", async () => {
    await paidOrder();
    const queue = new PostgresQueue(pool, { maxAttempts: 4, firstWaitSeconds: 10 });
    const waits: number[] = [];
    for (let i = 0; i < 4; i++) {
      await makeDue();
      await deliverEvents(pool, queue, broken);
      const [row] = await rowsOf("SELECT state, extract(epoch FROM next_try_at - now())::float AS wait FROM event_deliveries WHERE consumer = 'receipts'");
      if (row.state === "waiting") waits.push(row.wait);
    }
    // 10, 20 and 40 seconds, give or take a fifth.
    expect(waits).toHaveLength(3);
    waits.forEach((wait, index) => {
      expect(wait).toBeGreaterThan(10 * 2 ** index * 0.75);
      expect(wait).toBeLessThan(10 * 2 ** index * 1.25);
    });
    expect(await rowsOf("SELECT consumer, state, attempts, last_error FROM event_deliveries ORDER BY id")).toEqual([
      { consumer: "receipts", state: "dead", attempts: 4, last_error: "the printer is on fire" },
      { consumer: "packing", state: "done", attempts: 1, last_error: null },
    ]);
    await makeDue();
    expect(await deliverEvents(pool, queue)).toBe(0);
  });

  it("an event that kills its worker every time also ends up dead", async () => {
    await paidOrder();
    const queue = new PostgresQueue(pool, { maxAttempts: 2 });
    // Takes the events and never says anything about them, like a dead process.
    for (let i = 0; i < 3; i++) {
      await queue.receive(10);
      await makeDue();
    }
    expect(await deliveries()).toEqual([
      { consumer: "receipts", state: "dead", attempts: 2 },
      { consumer: "packing", state: "dead", attempts: 2 },
    ]);
  });

  it("a slow worker cannot overrule the one that took over", async () => {
    await paidOrder();
    const queue = new PostgresQueue(pool);
    const slow = (await queue.receive(1))[0]!;
    expect(await queue.receive(10)).toHaveLength(1);
    await makeDue();
    const next = (await queue.receive(1))[0]!;
    expect(next).toMatchObject({ id: slow.id, attempt: 2 });
    await queue.failed(slow, "too late");
    await queue.done(slow);
    expect((await rowsOf("SELECT state, last_error FROM event_deliveries WHERE id = $1", [slow.id]))[0]).toEqual({ state: "waiting", last_error: null });
    await queue.done(next);
    expect((await rowsOf("SELECT state FROM event_deliveries WHERE id = $1", [slow.id]))[0].state).toBe("done");
  });

  it("the team sees dead events and starts them again, others do not", async () => {
    const id = await paidOrder();
    await deliverEvents(pool, new PostgresQueue(pool, { maxAttempts: 1 }), broken);
    const admin = await createShopper(pool);
    await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const retry = (event: number, { cookie } = admin) => api.post(`/api/admin/events/${event}/retry`).set("Origin", testConfig.WEB_ORIGIN).set("Cookie", cookie);

    await api.get("/api/admin/events").set("Cookie", shopper.cookie).expect(403);
    const { body } = await api.get("/api/admin/events").set("Cookie", admin.cookie).expect(200);
    expect(body).toMatchObject({ counts: { waiting: 0, dead: 1 }, dead: [{ consumer: "receipts", status: "paid", orderId: id, attempts: 1, reason: "the printer is on fire" }] });
    await retry(body.dead[0].id, shopper).expect(403);
    expect(await count("receipts")).toBe(0);

    expect((await retry(body.dead[0].id).expect(200)).body.counts).toEqual({ waiting: 1, dead: 0 });
    await retry(body.dead[0].id).expect(409);
    await retry(999_999).expect(404);
    await deliverEvents(pool);
    expect(await count("receipts")).toBe(1);
  });

  it("old finished deliveries are deleted, all others stay", async () => {
    await paidOrder();
    await deliverEvents(pool, new PostgresQueue(pool, { maxAttempts: 1 }), broken);
    await pool.query("UPDATE event_deliveries SET finished_at = now() - interval '31 days', created_at = now() - interval '31 days'");
    await deleteOldDeliveries(pool);
    expect(await deliveries()).toEqual([{ consumer: "receipts", state: "dead", attempts: 1 }]);
  });
});

describe("killed workers", () => {
  const start = (crash = ""): ChildProcess =>
    spawn(process.execPath, ["--import", "tsx", "test/crashing-worker.ts"], { env: { ...process.env, TEST_DATABASE_URL: testDatabaseUrl, CRASH: crash }, stdio: ["ignore", "ignore", "inherit", "ipc"] });
  const ended = (worker: ChildProcess) => new Promise<NodeJS.Signals | null>((resolve) => worker.once("exit", (_code, signal) => resolve(signal)));
  const kill = async (worker: ChildProcess) => {
    const end = ended(worker);
    worker.kill("SIGKILL");
    await end;
  };
  async function until(condition: () => Promise<boolean>, what: string) {
    for (let i = 0; i < 400; i++) {
      if (await condition()) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Waited too long until ${what}`);
  }

  it.each([
    { crash: "before", receipts: 0 },
    { crash: "during", receipts: 0 },
    { crash: "after", receipts: 1 },
  ])("crash $crash the work is saved: nothing is lost or done twice", async ({ crash, receipts }) => {
    await paidOrder();
    expect(await ended(start(crash))).toBe("SIGKILL");
    // What the dead worker left behind: the work is there only if it was saved, and the queue does not know about it.
    expect(await count("receipts")).toBe(receipts);
    expect(await count("event_deliveries WHERE state = 'done'")).toBe(0);

    await until(async () => (await deliverEvents(pool), (await count("event_deliveries WHERE state = 'done'")) === 2), "everything is done");
    expect(await count("receipts")).toBe(1);
    expect(await count("packing_tasks WHERE state = 'open'")).toBe(1);
    expect((await deliveries()).every(({ attempts }) => attempts === 2)).toBe(true);
  });

  it("150 orders, 3 workers, and one of them killed again and again", { timeout: 60_000 }, async () => {
    const ORDERS = 150;
    const ids = await Promise.all(Array.from({ length: ORDERS }, placeOrder));
    const workers = [start(), start(), start()];
    // Orders are paid while the workers run and die.
    const paying = (async () => {
      for (const id of ids) await move(id, "paid");
    })();
    let kills = 0;
    while ((await count("event_deliveries WHERE state = 'done'")) < ORDERS * 2 && kills < 20) {
      const index = kills % workers.length;
      const isBusy = new Promise((resolve) => workers[index]!.once("message", resolve));
      if (!(await Promise.race([isBusy, new Promise<false>((resolve) => setTimeout(resolve, 3000, false))]))) break;
      // It has just taken up to 10 events. Somewhere in the middle of them, it dies.
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 100));
      await kill(workers[index]!);
      workers[index] = start();
      kills++;
    }
    await paying;
    await until(async () => (await count("event_deliveries WHERE state = 'done'")) === ORDERS * 2, "everything is done");
    await Promise.all(workers.map(kill));

    // 0 lost: every order has both. 0 twice: and nothing more.
    expect(await count("receipts")).toBe(ORDERS);
    expect(await count("packing_tasks WHERE state = 'open'")).toBe(ORDERS);
    expect(await count("orders o WHERE o.status = 'paid' AND EXISTS (SELECT 1 FROM receipts r WHERE r.order_id = o.id)")).toBe(ORDERS);
    expect(await count("event_deliveries")).toBe(ORDERS * 2);
    // Otherwise the kills hit only idle workers, and this test would prove nothing.
    const interrupted = await count("event_deliveries WHERE attempts > 1");
    console.info(`${kills} workers killed, ${interrupted} deliveries interrupted and repeated`);
    expect(interrupted).toBeGreaterThan(0);
  });

  it("two workers never take the same event", async () => {
    await Promise.all(Array.from({ length: 40 }, paidOrder));
    const queues = Array.from({ length: 8 }, () => new PostgresQueue(pool));
    const taken = (await Promise.all(queues.map((queue) => queue.receive(10)))).flat().map(({ id }) => id);
    expect(taken).toHaveLength(80);
    expect(new Set(taken).size).toBe(80);
  });
});

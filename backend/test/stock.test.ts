import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withTransaction } from "../src/db/pool.js";
import { startJobs } from "../src/jobs/scheduler.js";
import { moveOrder } from "../src/orders/state.js";
import { expireOrders } from "../src/stock/expire-orders.js";
import { contact, createShopper, createTestApp, createTestPool, resetDatabase, testConfig } from "./helpers.js";

// 20 connections, so many transactions really run at the same time.
const pool = createTestPool(20);
const { app, payments } = createTestApp(pool);
// One open port for all requests. Otherwise every request would start a server of its own.
const server = app.listen(0);
const api = request(server);

beforeAll(() => new Promise<void>((resolve) => (server.listening ? resolve() : server.once("listening", () => resolve()))));
beforeEach(() => resetDatabase(pool));
afterAll(async () => {
  server.close();
  await pool.end();
});

interface Line {
  slug: string;
  quantity: number;
}

const stockOf = async (slug: string) => {
  const { rows } = await pool.query<{ stock: number; reserved: number }>("SELECT stock, reserved FROM products WHERE slug = $1", [slug]);
  return rows[0]!;
};
const setStock = (slug: string, stock: number) => pool.query("UPDATE products SET stock = $2 WHERE slug = $1", [slug, stock]);

async function order(cookie: string, lines: Line[]) {
  const { rows } = await pool.query<{ id: number; slug: string; price: number }>(
    "SELECT id, slug, price_minor AS price FROM products WHERE slug = ANY($1)",
    [lines.map(({ slug }) => slug)],
  );
  const items = lines.map(({ slug, quantity }) => ({ productId: rows.find((row) => row.slug === slug)!.id, quantity }));
  const expectedTotalMinor = lines.reduce((sum, line) => sum + rows.find((row) => row.slug === line.slug)!.price * line.quantity, 0);
  return api
    .post("/api/orders")
    .set("Origin", testConfig.WEB_ORIGIN)
    .set("Cookie", cookie)
    .set("Idempotency-Key", crypto.randomUUID())
    .send({ items, contact, expectedTotalMinor });
}

const shoppers = (count: number) => Promise.all(Array.from({ length: count }, () => createShopper(pool)));
const makeLate = () => pool.query("UPDATE orders SET expires_at = now() - interval '1 second'");

describe("the last piece", () => {
  it("goes to exactly one of 100 buyers", async () => {
    await setStock("mustard-armchair", 1);
    const buyers = await shoppers(100);
    const answers = await Promise.all(buyers.map(({ cookie }) => order(cookie, [{ slug: "mustard-armchair", quantity: 1 }])));

    const won = answers.filter(({ status }) => status === 201);
    const lost = answers.filter(({ status, body }) => status === 409 && body.error.code === "items_unavailable");
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(99);
    expect(await stockOf("mustard-armchair")).toEqual({ stock: 1, reserved: 1 });
    const { rows } = await pool.query("SELECT count(*) AS n FROM orders");
    expect(rows[0].n).toBe(1);
  });

  it("never promises more than there is when buyers want different amounts", async () => {
    await setStock("plain-white-mug", 25);
    const buyers = await shoppers(40);
    const answers = await Promise.all(
      buyers.map(({ cookie }, index) => order(cookie, [{ slug: "plain-white-mug", quantity: (index % 3) + 1 }])),
    );
    const promised = answers
      .filter(({ status }) => status === 201)
      .reduce((sum, { body }) => sum + (body.items[0].quantity as number), 0);
    expect(promised).toBeLessThanOrEqual(25);
    // Someone who wanted 1 was refused only if nothing was left, so at most 1 or 2 pieces can remain.
    expect(promised).toBeGreaterThanOrEqual(23);
    expect((await stockOf("plain-white-mug")).reserved).toBe(promised);
  });

  it("does not deadlock when carts hold the same products in another order", async () => {
    const slugs = ["raw-forest-honey", "plain-white-mug", "white-cotton-tee"];
    const buyers = await shoppers(40);
    const answers = await Promise.all(
      buyers.map(({ cookie }, index) =>
        order(cookie, (index % 2 ? slugs : slugs.toReversed()).map((slug) => ({ slug, quantity: 1 }))),
      ),
    );
    expect(answers.every(({ status }) => status === 201)).toBe(true);
    for (const slug of slugs) expect((await stockOf(slug)).reserved).toBe(40);
  });

  it("holds nothing when one product of the cart is short", async () => {
    await setStock("mustard-armchair", 0);
    const { cookie } = await createShopper(pool);
    const answer = await order(cookie, [
      { slug: "raw-forest-honey", quantity: 1 },
      { slug: "mustard-armchair", quantity: 1 },
    ]);
    expect(answer.status).toBe(409);
    expect((await stockOf("raw-forest-honey")).reserved).toBe(0);
  });
});

describe("holding", () => {
  it("hides held pieces from other shoppers", async () => {
    await setStock("mustard-armchair", 4);
    const { cookie } = await createShopper(pool);
    await order(cookie, [{ slug: "mustard-armchair", quantity: 3 }]);
    expect((await api.get("/api/products/mustard-armchair")).body.available).toBe(1);
  });

  it("gives late orders' pieces back once, also when two servers run the job", async () => {
    await setStock("mustard-armchair", 10);
    for (const { cookie } of await shoppers(6)) await order(cookie, [{ slug: "mustard-armchair", quantity: 1 }]);
    expect(await expireOrders(pool, payments)).toBe(0);
    await makeLate();
    const done = await Promise.all([expireOrders(pool, payments), expireOrders(pool, payments)]);
    expect(done[0] + done[1]).toBe(6);
    expect(await stockOf("mustard-armchair")).toEqual({ stock: 10, reserved: 0 });
    const { rows } = await pool.query("SELECT DISTINCT status, stock_state FROM orders");
    expect(rows).toEqual([{ status: "expired", stock_state: "released" }]);
  });

  it("lets the next buyer in after the time is up", async () => {
    await setStock("mustard-armchair", 1);
    const [first, second] = await shoppers(2);
    const line = [{ slug: "mustard-armchair", quantity: 1 }];
    expect((await order(first!.cookie, line)).status).toBe(201);
    expect((await order(second!.cookie, line)).status).toBe(409);
    await makeLate();
    await expireOrders(pool, payments);
    expect((await order(second!.cookie, line)).status).toBe(201);
  });

  it("leaves an order alone while it is being paid", async () => {
    const { cookie } = await createShopper(pool);
    const { body } = await order(cookie, [{ slug: "mustard-armchair", quantity: 1 }]);
    await makeLate();
    await withTransaction(pool, async (tx) => {
      await tx.query("SELECT 1 FROM orders WHERE id = $1 FOR UPDATE", [body.id]);
      expect(await expireOrders(pool, payments)).toBe(0);
      await moveOrder(tx, body.id, "paid");
    });
    expect(await expireOrders(pool, payments)).toBe(0);
    expect(await stockOf("mustard-armchair")).toEqual({ stock: 3, reserved: 0 });
  });

  it("is protected by the database itself", async () => {
    await expect(pool.query("UPDATE products SET reserved = stock + 1")).rejects.toThrow(/products_reserved_check/);
  });
});

describe("scheduler", () => {
  it("never overlaps a job, survives an error and stops cleanly", async () => {
    let active = 0;
    let most = 0;
    let rounds = 0;
    const jobs = startJobs([
      {
        name: "test",
        everyMs: 1,
        run: async () => {
          most = Math.max(most, ++active);
          await new Promise((resolve) => setTimeout(resolve, 10));
          active--;
          if (++rounds === 1) throw new Error("expected in this test");
        },
      },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await jobs.stop();
    const after = rounds;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(most).toBe(1);
    expect(active).toBe(0);
    expect(after).toBeGreaterThan(1);
    expect(rounds).toBe(after);
  });
});

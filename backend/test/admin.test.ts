import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { withTransaction } from "../src/db/pool.js";
import { moveOrder } from "../src/orders/state.js";
import { contact, createShopper, createTestApp, createTestPool, resetDatabase, testConfig } from "./helpers.js";

const pool = createTestPool();
const { app } = createTestApp(pool);
const api = request(app);
let shopper: { id: number; cookie: string };
let admin: { id: number; cookie: string };
const mug = "plain-white-mug";

beforeEach(async () => {
  await resetDatabase(pool);
  await pool.query("UPDATE products SET stock = 10 WHERE slug = $1", [mug]);
  shopper = await createShopper(pool);
  admin = await createShopper(pool);
  await pool.query("UPDATE users SET role = 'admin', name = 'Hana' WHERE id = $1", [admin.id]);
});
afterAll(() => pool.end());

const get = (path: string, { cookie } = admin) => api.get(path).set("Cookie", cookie);
const post = (path: string, body: object = {}, { cookie } = admin) =>
  api.post(path).set("Origin", testConfig.WEB_ORIGIN).set("Cookie", cookie).send(body);

async function placeOrder(who = shopper): Promise<{ id: string; number: number }> {
  const { body: product } = await api.get(`/api/products/${mug}`);
  const { body } = await post("/api/orders", { items: [{ productId: product.id, quantity: 1 }], contact, expectedTotalMinor: product.priceMinor }, who)
    .set("Idempotency-Key", crypto.randomUUID())
    .expect(201);
  return body;
}
async function paidOrder(): Promise<{ id: string; number: number }> {
  const order = await placeOrder();
  await withTransaction(pool, (tx) => moveOrder(tx, order.id, "paid"));
  return order;
}
const addPayment = async (orderId: string, status: string): Promise<string> =>
  (await pool.query("INSERT INTO payments (order_id, tx_ref, amount_minor, status) VALUES ($1, gen_random_uuid(), 100, $2) RETURNING id", [orderId, status])).rows[0].id;
const productId = async () => (await pool.query("SELECT id FROM products WHERE slug = $1", [mug])).rows[0].id as number;
const statusOf = async (id: string) => (await pool.query("SELECT status FROM orders WHERE id = $1", [id])).rows[0].status as string;

describe("who may do what", () => {
  it("refuses visitors and customers on every admin address", async () => {
    const { id } = await paidOrder();
    const calls: [string, "get" | "post"][] = [
      ["/api/admin/orders", "get"], [`/api/admin/orders/${id}`, "get"], [`/api/admin/orders/${id}/status`, "post"],
      [`/api/admin/payments/${id}/refunded`, "post"], ["/api/admin/stock", "get"], ["/api/admin/stock/1", "post"], ["/api/admin/anything", "get"],
      ["/api/admin/events", "get"], ["/api/admin/events/1/retry", "post"],
    ];
    for (const [path, method] of calls) {
      await api[method](path).set("Origin", testConfig.WEB_ORIGIN).expect(401);
      await api[method](path).set("Origin", testConfig.WEB_ORIGIN).set("Cookie", shopper.cookie).expect(403);
    }
    expect(await statusOf(id)).toBe("paid");
  });

  it("stops an admin at once when the role is taken away", async () => {
    await get("/api/admin/stock").expect(200);
    await pool.query("UPDATE users SET role = 'customer' WHERE id = $1", [admin.id]);
    await get("/api/admin/stock").expect(403);
  });

  it("does not let another website act for an admin", async () => {
    const { id } = await paidOrder();
    await api.post(`/api/admin/orders/${id}/status`).set("Origin", "https://evil.test").set("Cookie", admin.cookie).send({ status: "packed" }).expect(403);
  });
});

describe("moving an order along", () => {
  it("goes paid, packed, shipped, delivered, and writes down who and when", async () => {
    const { id } = await paidOrder();
    await post(`/api/admin/orders/${id}/status`, { status: "packed", note: "Fragile, use the big box" }).expect(200);
    await post(`/api/admin/orders/${id}/status`, { status: "shipped" }).expect(200);
    const { body } = await post(`/api/admin/orders/${id}/status`, { status: "delivered" }).expect(200);
    expect(body.history.map(({ status, by, note }: Record<string, unknown>) => [status, by, note])).toEqual([
      ["pending_payment", null, null],
      ["paid", null, null],
      ["packed", "Hana", "Fragile, use the big box"],
      ["shipped", "Hana", null],
      ["delivered", "Hana", null],
    ]);
  });

  it("shows the customer the steps, but not names or notes", async () => {
    const { id } = await paidOrder();
    await post(`/api/admin/orders/${id}/status`, { status: "packed", note: "secret" });
    const { body, text } = await get(`/api/orders/${id}`, shopper).expect(200);
    expect(body.history.map(({ status }: { status: string }) => status)).toEqual(["pending_payment", "paid", "packed"]);
    expect(text).not.toMatch(/secret|Hana/);
  });

  it("refuses to skip a step or to go back", async () => {
    const { id } = await paidOrder();
    expect((await post(`/api/admin/orders/${id}/status`, { status: "shipped" }).expect(409)).body.error.code).toBe("order_changed");
    await post(`/api/admin/orders/${id}/status`, { status: "packed" });
    await post(`/api/admin/orders/${id}/status`, { status: "shipped" });
    await post(`/api/admin/orders/${id}/status`, { status: "packed" }).expect(409);
    await post(`/api/admin/orders/${id}/status`, { status: "paid" }).expect(400);
    await post(`/api/admin/orders/${crypto.randomUUID()}/status`, { status: "packed" }).expect(404);
  });

  it("never packs an order that is not paid", async () => {
    const { id } = await placeOrder();
    await post(`/api/admin/orders/${id}/status`, { status: "packed" }).expect(409);
  });

  it("writes one step for a double click", async () => {
    const { id } = await paidOrder();
    const answers = await Promise.all([1, 2, 3].map(() => post(`/api/admin/orders/${id}/status`, { status: "packed" })));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(answers[0]!.body.history).toHaveLength(3);
  });
});

describe("refunds", () => {
  it("closes an order once all the money is back", async () => {
    const { id } = await placeOrder();
    await withTransaction(pool, (tx) => moveOrder(tx, id, "needs_refund"));
    const [first, second] = [await addPayment(id, "refund_due"), await addPayment(id, "refund_due")];
    expect((await post(`/api/admin/payments/${first}/refunded`).expect(200)).body.status).toBe("needs_refund");
    expect((await post(`/api/admin/payments/${second}/refunded`).expect(200)).body.status).toBe("refunded");
    await post(`/api/admin/payments/${second}/refunded`).expect(200);
  });

  it("keeps a paid order going when only the extra payment is returned", async () => {
    const { id } = await paidOrder();
    const good = await addPayment(id, "succeeded");
    const extra = await addPayment(id, "refund_due");
    expect((await post(`/api/admin/payments/${extra}/refunded`)).body.status).toBe("paid");
    await post(`/api/admin/orders/${id}/status`, { status: "packed" });
    expect((await post(`/api/admin/payments/${good}/refunded`)).body).toMatchObject({ status: "refunded" });
    await post(`/api/admin/orders/${id}/status`, { status: "shipped" }).expect(409);
  });

  it("refuses when no money came in", async () => {
    const { id } = await placeOrder();
    await post(`/api/admin/payments/${await addPayment(id, "failed")}/refunded`).expect(409);
    await post(`/api/admin/payments/${crypto.randomUUID()}/refunded`).expect(404);
  });
});

describe("lists", () => {
  it("gives each view the right orders, and counts them", async () => {
    const waiting = await placeOrder();
    const first = await paidOrder();
    const second = await paidOrder();
    await addPayment(second.id, "refund_due");
    const numbers = async (query: string) => (await get(`/api/admin/orders?${query}`).expect(200)).body.items.map((order: { number: number }) => order.number);
    expect(await numbers("view=to_pack")).toEqual([first.number, second.number]);
    expect(await numbers("view=refunds")).toEqual([second.number]);
    expect(await numbers("view=all")).toEqual([second.number, first.number, waiting.number]);
    expect(await numbers(`view=all&number=${first.number}`)).toEqual([first.number]);
    expect((await get("/api/admin/orders")).body.counts).toEqual({ to_pack: 2, to_ship: 0, on_the_way: 0, refunds: 1 });
    await get("/api/admin/orders?view=nope").expect(400);
  });

  it("walks through pages without missing or repeating an order", async () => {
    const placed = [];
    for (let n = 0; n < 5; n++) placed.push((await placeOrder()).number);
    const walk = async (path: string, parameter: string, who = admin) => {
      const seen: number[] = [];
      for (let next: number | null = null, page = 0; page === 0 || next; page++) {
        const response = await get(`${path}limit=2${next ? `&${parameter}=${next}` : ""}`, who).expect(200);
        const body = response.body as { items: { number: number }[]; next: number | null };
        seen.push(...body.items.map(({ number }) => number));
        next = body.next;
      }
      return seen;
    };
    expect(await walk("/api/admin/orders?view=all&", "after")).toEqual(placed.toReversed());
    expect(await walk("/api/orders?", "before", shopper)).toEqual(placed.toReversed());
  });

  it("shows a customer only their own orders", async () => {
    await placeOrder();
    const other = await createShopper(pool);
    expect((await get("/api/orders", other).expect(200)).body).toEqual({ items: [], next: null });
    await api.get("/api/orders").expect(401);
  });
});

describe("stock by hand", () => {
  const change = async (body: object) => post(`/api/admin/stock/${await productId()}`, { id: crypto.randomUUID(), reason: "delivery", ...body });

  it("adds and removes pieces and remembers who did it", async () => {
    expect((await change({ change: 5 })).body).toEqual({ stock: 15, reserved: 0 });
    expect((await change({ change: -3, reason: "damaged" })).body).toEqual({ stock: 12, reserved: 0 });
    const { body } = await get("/api/admin/stock");
    expect(body.changes).toMatchObject([
      { change: -3, stockAfter: 12, reason: "damaged", by: "Hana" },
      { change: 5, stockAfter: 15, reason: "delivery", by: "Hana" },
    ]);
  });

  it("counts a repeated request once, even at the same moment", async () => {
    const id = crypto.randomUUID();
    const answers = await Promise.all([1, 2, 3, 4].map(() => change({ id, change: 5 })));
    for (const { status, body } of answers) expect([status, body.stock]).toEqual([200, 15]);
  });

  it("cannot take away pieces that orders are waiting for", async () => {
    await placeOrder();
    const { status, body } = await change({ change: -10, reason: "damaged" });
    expect([status, body.error.code]).toEqual([409, "not_enough_stock"]);
    expect(body.error.message).toContain("at most 9");
    expect((await change({ change: -9, reason: "damaged" })).status).toBe(200);
  });

  it("loses nothing when changes and sales happen together", async () => {
    await Promise.all([...Array.from({ length: 6 }, () => change({ change: 2 })), ...Array.from({ length: 6 }, () => paidOrder())]);
    const { rows } = await pool.query("SELECT stock, reserved FROM products WHERE slug = $1", [mug]);
    expect(rows[0]).toEqual({ stock: 10 + 12 - 6, reserved: 0 });
  });

  it("checks the input", async () => {
    for (const wrong of [{ change: 0 }, { change: 1.5 }, { change: 1, reason: "gift" }, { change: 1, id: "1" }]) {
      expect((await change(wrong)).status).toBe(400);
    }
    await post("/api/admin/stock/999999", { id: crypto.randomUUID(), change: 1, reason: "delivery" }).expect(404);
  });
});

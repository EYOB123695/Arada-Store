import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFakeChapa, type FakeChapa } from "../src/dev/fake-chapa.js";
import { fromBirr, toBirr } from "../src/payments/chapa.js";
import type { PaymentService } from "../src/payments/service.js";
import { expireOrders } from "../src/stock/expire-orders.js";
import { contact, createTestApp, createTestPool, resetDatabase, testConfig } from "./helpers.js";

const pool = createTestPool();
let fake: FakeChapa;
let fakeServer: Server;
let payments: PaymentService;
let api: ReturnType<typeof request>;
let cookie: string;
let honey: { id: number; priceMinor: number };
let mug: { id: number; priceMinor: number };

const key = () => crypto.randomUUID();

beforeAll(async () => {
  fake = createFakeChapa({ publicUrl: "http://fake.test", secretKey: testConfig.CHAPA_SECRET_KEY });
  fakeServer = await new Promise((resolve) => {
    const server = fake.app.listen(0, () => resolve(server));
  });
  const baseUrl = `http://127.0.0.1:${(fakeServer.address() as AddressInfo).port}/v1`;
  const created = createTestApp(pool, { CHAPA_BASE_URL: baseUrl });
  payments = created.payments;
  api = request(created.app);
});
afterAll(async () => {
  fakeServer.close();
  await pool.end();
});

beforeEach(async () => {
  fake.failWith = undefined;
  await resetDatabase(pool);
  cookie = await signUp("selam@example.com");
  honey = (await api.get("/api/products/raw-forest-honey")).body;
  mug = (await api.get("/api/products/plain-white-mug")).body;
});

async function signUp(email: string): Promise<string> {
  const response = await api
    .post("/api/auth/register")
    .set("Origin", testConfig.WEB_ORIGIN)
    .send({ name: "Selam", email, password: "three blue buses" });
  return response.get("Set-Cookie")![0]!.split(";")[0]!;
}

const post = (path: string, as = cookie) => api.post(path).set("Origin", testConfig.WEB_ORIGIN).set("Cookie", as);
const body = () => ({
  items: [
    { productId: honey.id, quantity: 2 },
    { productId: mug.id, quantity: 1 },
  ],
  contact,
  expectedTotalMinor: honey.priceMinor * 2 + mug.priceMinor,
});
const order = (idempotencyKey: string, payload: object = body(), as = cookie) =>
  post("/api/orders", as).set("Idempotency-Key", idempotencyKey).send(payload);
const countOrders = async () => (await pool.query("SELECT count(*) AS n FROM orders")).rows[0].n as number;

describe("prices", () => {
  it("come from the database, whatever the browser claims", async () => {
    const cheat = { ...body(), items: body().items.map((item) => ({ ...item, priceMinor: 1, unitPriceMinor: 1 })) };
    const { body: created } = await order(key(), cheat).expect(201);
    expect(created.totalMinor).toBe(honey.priceMinor * 2 + mug.priceMinor);

    const { body: refused } = await order(key(), { ...body(), expectedTotalMinor: 1 }).expect(409);
    expect(refused.error).toMatchObject({ code: "price_changed", details: { totalMinor: created.totalMinor } });
    expect(await countOrders()).toBe(1);
  });

  it("stay as they were on old orders", async () => {
    const { body: created } = await order(key()).expect(201);
    await pool.query("UPDATE products SET price_minor = 999900, name = 'Renamed'");
    const { body: later } = await api.get(`/api/orders/${created.id}`).set("Cookie", cookie).expect(200);
    expect(later.items).toEqual(created.items);
    expect(later.totalMinor).toBe(created.totalMinor);
  });

  it("are quoted together with stock problems", async () => {
    await pool.query("UPDATE products SET stock = 1 WHERE id = $1", [honey.id]);
    const items = [{ productId: honey.id, quantity: 2 }, { productId: 999999, quantity: 1 }];
    const { body: quote } = await api.post("/api/cart/quote").send({ items }).expect(200);
    expect(quote.items.map((item: { problem: string }) => item.problem)).toEqual(["not_enough", "not_sold"]);
    const { body: refused } = await order(key(), { ...body(), items }).expect(409);
    expect(refused.error.code).toBe("items_unavailable");
    expect(await countOrders()).toBe(0);
  });
});

describe("idempotency", () => {
  it("creates one order for 10 clicks at the same moment", async () => {
    const sameKey = key();
    const answers = await Promise.all(Array.from({ length: 10 }, () => order(sameKey)));
    expect(answers.map(({ status }) => status).sort()).toEqual([...Array<number>(9).fill(200), 201]);
    expect(new Set(answers.map((answer) => answer.body.id)).size).toBe(1);
    expect(await countOrders()).toBe(1);
    const lines = await pool.query("SELECT count(*) AS n FROM order_items");
    expect(lines.rows[0].n).toBe(2);
  });

  it("gives the first order back on a late retry, even when prices changed since", async () => {
    const sameKey = key();
    const first = await order(sameKey).expect(201);
    await pool.query("UPDATE products SET price_minor = price_minor + 100");
    const retry = await order(sameKey).expect(200);
    expect(retry.body).toEqual(first.body);
  });

  it("does not care about the order of the items, but refuses a different cart", async () => {
    const sameKey = key();
    await order(sameKey).expect(201);
    await order(sameKey, { ...body(), items: body().items.reverse() }).expect(200);
    const other = { ...body(), items: [{ productId: mug.id, quantity: 1 }], expectedTotalMinor: mug.priceMinor };
    expect((await order(sameKey, other).expect(422)).body.error.code).toBe("key_reused");
  });

  it("keeps the same key of two people apart", async () => {
    const sameKey = key();
    const other = await signUp("dawit@example.com");
    await order(sameKey).expect(201);
    await order(sameKey, body(), other).expect(201);
  });

  it("needs a key", async () => {
    const { body: refused } = await post("/api/orders").send(body()).expect(400);
    expect(refused.error.details[0].field).toBe("idempotency-key");
  });
});

describe("saving an order", () => {
  it("saves all or nothing", async () => {
    await pool.query("ALTER TABLE order_items ADD CONSTRAINT break_it CHECK (quantity <> 2)");
    try {
      await order(key()).expect(500);
      expect(await countOrders()).toBe(0);
    } finally {
      await pool.query("ALTER TABLE order_items DROP CONSTRAINT break_it");
    }
  });

  it("checks the input", async () => {
    const wrong = [
      { ...body(), items: [] },
      { ...body(), items: [{ productId: honey.id, quantity: 0 }] },
      { ...body(), items: [{ productId: honey.id, quantity: 1.5 }] },
      { ...body(), items: [{ productId: honey.id, quantity: 1 }, { productId: honey.id, quantity: 1 }] },
      { ...body(), contact: { ...contact, phone: "12345" } },
      { ...body(), contact: { ...contact, subCity: "Paris" } },
    ];
    for (const payload of wrong) await order(key(), payload).expect(400);
  });

  it("is private to its owner", async () => {
    const { body: created } = await order(key()).expect(201);
    const other = await signUp("dawit@example.com");
    await api.get(`/api/orders/${created.id}`).set("Cookie", other).expect(404);
    await post(`/api/orders/${created.id}/payment`, other).expect(404);
    await api.get(`/api/orders/${created.id}`).expect(401);
  });
});

describe("paying", () => {
  const start = (id: string) => post(`/api/orders/${id}/payment`);
  const check = (id: string) => post(`/api/orders/${id}/payment/check`);
  const txRef = (url: string) => url.split("/pay/")[1]!;

  it("charges the order's own total and marks it paid only after Chapa confirms", async () => {
    const { body: created } = await order(key()).expect(201);
    const { body: payment } = await start(created.id).expect(200);
    const atChapa = fake.payments.get(txRef(payment.checkoutUrl))!;
    expect(atChapa.amount).toBe(toBirr(created.totalMinor));

    expect((await check(created.id)).body.status).toBe("pending_payment");
    atChapa.status = "success";
    expect((await check(created.id)).body.status).toBe("paid");
    const { rows } = await pool.query("SELECT stock, reserved FROM products WHERE id = $1", [mug.id]);
    expect(rows[0]).toEqual({ stock: 199, reserved: 0 });
    expect((await start(created.id).expect(409)).body.error.code).toBe("not_payable");
  });

  it("opens one payment page for clicks at the same moment", async () => {
    const { body: created } = await order(key()).expect(201);
    const before = fake.payments.size;
    const answers = await Promise.all([1, 2, 3, 4].map(() => start(created.id)));
    expect(fake.payments.size).toBe(before + 1);
    for (const { status } of answers) expect([200, 409]).toContain(status);
    await start(created.id).expect(200);
    expect(fake.payments.size).toBe(before + 1);
  });

  it.each([
    ["a smaller amount", { amount: "1.00" }],
    ["another currency", { currency: "USD" }],
  ])("does not accept %s", async (_what, change) => {
    const { body: created } = await order(key()).expect(201);
    const { body: payment } = await start(created.id);
    Object.assign(fake.payments.get(txRef(payment.checkoutUrl))!, change, { status: "success" });
    expect((await check(created.id)).body.status).toBe("needs_refund");
    const { rows } = await pool.query("SELECT status FROM payments");
    expect(rows).toEqual([{ status: "refund_due" }]);
  });

  it("survives Chapa being down and lets the shopper try again", async () => {
    const { body: created } = await order(key()).expect(201);
    fake.failWith = 500;
    expect((await start(created.id).expect(502)).body.error.code).toBe("payment_unavailable");
    fake.failWith = undefined;
    await start(created.id).expect(200);
    fake.failWith = 500;
    expect((await check(created.id).expect(200)).body.status).toBe("pending_payment");
  });

  it("lets the shopper pay again after a cancelled payment", async () => {
    const { body: created } = await order(key()).expect(201);
    const first = (await start(created.id)).body.checkoutUrl;
    fake.payments.get(txRef(first))!.status = "failed/cancelled";
    await check(created.id);
    const second = (await start(created.id).expect(200)).body.checkoutUrl;
    expect(second).not.toBe(first);
  });
});

describe("money that arrives late", () => {
  async function lateOrder() {
    const { body: created } = await order(key()).expect(201);
    const { body: payment } = await post(`/api/orders/${created.id}/payment`);
    await pool.query("UPDATE orders SET expires_at = now() - interval '1 second'");
    await expireOrders(pool, payments);
    fake.payments.get(payment.checkoutUrl.split("/pay/")[1])!.status = "success";
    return created.id as string;
  }
  const check = async (id: string) => (await post(`/api/orders/${id}/payment/check`)).body.status as string;
  const honeyStock = async () => (await pool.query("SELECT stock, reserved FROM products WHERE id = $1", [honey.id])).rows[0];

  it("still buys the goods when they are there", async () => {
    const before = await honeyStock();
    expect(await check(await lateOrder())).toBe("paid");
    expect(await honeyStock()).toEqual({ stock: before.stock - 2, reserved: 0 });
  });

  it("is marked for a refund when the goods are gone", async () => {
    const id = await lateOrder();
    await pool.query("UPDATE products SET stock = 1 WHERE id = $1", [honey.id]);
    expect(await check(id)).toBe("needs_refund");
    expect(await honeyStock()).toEqual({ stock: 1, reserved: 0 });
  });
});

describe("birr and santim", () => {
  it("convert without rounding errors", () => {
    for (const minor of [1, 9, 10, 115, 78050, 2_100_000_000]) expect(fromBirr(toBirr(minor))).toBe(minor);
    expect(fromBirr(1.15)).toBe(115);
    expect(fromBirr("400.00")).toBe(40000);
    expect(fromBirr(100)).toBe(10000);
    for (const bad of ["1.005", "-1", "1e3", "abc", ""]) expect(fromBirr(bad)).toBeUndefined();
  });
});

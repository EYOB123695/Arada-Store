import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFakeChapa, signatureHeaders, webhookBody, type FakeChapa, type FakePayment } from "../src/dev/fake-chapa.js";
import { canMove, type OrderStatus } from "../src/orders/state.js";
import type { PaymentService } from "../src/payments/service.js";
import { hasValidSignature } from "../src/payments/webhook.js";
import { expireOrders } from "../src/stock/expire-orders.js";
import { contact, createShopper, createTestApp, createTestPool, resetDatabase, testConfig } from "./helpers.js";

const pool = createTestPool();
const secret = testConfig.CHAPA_WEBHOOK_SECRET;
let fake: FakeChapa;
let fakeServer: Server;
let payments: PaymentService;
let api: ReturnType<typeof request>;
let cookie: string;

beforeAll(async () => {
  fake = createFakeChapa({ publicUrl: "http://fake.test", secretKey: testConfig.CHAPA_SECRET_KEY });
  fakeServer = await new Promise((resolve) => {
    const server = fake.app.listen(0, () => resolve(server));
  });
  const created = createTestApp(pool, { CHAPA_BASE_URL: `http://127.0.0.1:${(fakeServer.address() as AddressInfo).port}/v1` });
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
  await pool.query("UPDATE products SET stock = 1 WHERE slug = 'mustard-armchair'");
  ({ cookie } = await createShopper(pool));
});

const post = (path: string, as = cookie) => api.post(path).set("Origin", testConfig.WEB_ORIGIN).set("Cookie", as);

async function buyChair(as = cookie): Promise<{ id: string; txRef: string; atChapa: FakePayment }> {
  const { body: chair } = await api.get("/api/products/mustard-armchair");
  const { body: order } = await post("/api/orders", as)
    .set("Idempotency-Key", crypto.randomUUID())
    .send({ items: [{ productId: chair.id, quantity: 1 }], contact, expectedTotalMinor: chair.priceMinor })
    .expect(201);
  return { id: order.id, ...(await openPage(order.id, as)) };
}
async function openPage(orderId: string, as = cookie) {
  const { body } = await post(`/api/orders/${orderId}/payment`, as).expect(200);
  const txRef = (body.checkoutUrl as string).split("/pay/")[1]!;
  return { txRef, atChapa: fake.payments.get(txRef)! };
}
function deliver(txRef: string, payment: FakePayment, headers?: Record<string, string>) {
  const body = webhookBody(txRef, payment);
  return api
    .post("/api/payments/chapa/webhook")
    .set("Content-Type", "application/json")
    .set(headers ?? signatureHeaders(body, secret))
    .send(body);
}
const statusOf = async (id: string) => (await pool.query("SELECT status FROM orders WHERE id = $1", [id])).rows[0].status as OrderStatus;
const paymentStatus = async (txRef: string) => (await pool.query("SELECT status FROM payments WHERE tx_ref = $1", [txRef])).rows[0].status as string;
const chairStock = async () => (await pool.query("SELECT stock, reserved FROM products WHERE slug = 'mustard-armchair'")).rows[0];
const makeDue = () => pool.query("UPDATE payments SET next_check_at = now() WHERE next_check_at IS NOT NULL");
const makeLate = () => pool.query("UPDATE orders SET expires_at = now() - interval '1 second'");
const sellChairElsewhere = () => pool.query("UPDATE products SET stock = 0 WHERE slug = 'mustard-armchair'");

describe("webhook signature", () => {
  it("pays the order when it is right, without the shopper coming back", async () => {
    const { id, txRef, atChapa } = await buyChair();
    atChapa.status = "success";
    await deliver(txRef, atChapa).expect(200);
    expect(await statusOf(id)).toBe("paid");
    expect(await chairStock()).toEqual({ stock: 0, reserved: 0 });
  });

  it("refuses a missing, wrong or reused one", async () => {
    const { id, txRef, atChapa } = await buyChair();
    atChapa.status = "success";
    const good = signatureHeaders(webhookBody(txRef, atChapa), secret);
    await deliver(txRef, atChapa, {}).expect(401);
    await deliver(txRef, atChapa, signatureHeaders(webhookBody(txRef, atChapa), "another secret")).expect(401);
    // The signature of one message does not fit another.
    await deliver(txRef, { ...atChapa, amount: "1.00" }, good).expect(401);
    // This header is the same for all messages, so it proves nothing about this one.
    await deliver(txRef, atChapa, { "chapa-signature": good["chapa-signature"]! }).expect(401);
    expect(await statusOf(id)).toBe("pending_payment");
  });

  it("accepts the raw text and Chapa's documented re-written form", () => {
    const spaced = Buffer.from('{ "tx_ref": "a\\/b" }');
    const signed = (text: string) => signatureHeaders(text, secret)["x-chapa-signature"];
    expect(hasValidSignature(spaced, signed(spaced.toString()), secret)).toBe(true);
    expect(hasValidSignature(spaced, signed('{"tx_ref":"a/b"}'), secret)).toBe(true);
    expect(hasValidSignature(Buffer.from("not json"), signed("not json"), secret)).toBe(false);
    expect(hasValidSignature(spaced, "zz", secret)).toBe(false);
  });

  it("answers 200 to signed messages that are not about our orders", async () => {
    const body = JSON.stringify({ event: "payout.success", reference: "x" });
    const send = (text: string) =>
      api.post("/api/payments/chapa/webhook").set("Content-Type", "application/json").set(signatureHeaders(text, secret)).send(text);
    await send(body).expect(200);
    await send(JSON.stringify({ event: "charge.success", tx_ref: "someone-else" })).expect(200);
  });
});

describe("messages are hints, not facts", () => {
  it("does not believe 'success' when Chapa's own API says otherwise", async () => {
    const { id, txRef, atChapa } = await buyChair();
    await deliver(txRef, { ...atChapa, status: "success" }).expect(200);
    expect(await statusOf(id)).toBe("pending_payment");
  });

  it("handles the same message 10 times at once exactly once", async () => {
    const { id, txRef, atChapa } = await buyChair();
    atChapa.status = "success";
    const answers = await Promise.all(Array.from({ length: 10 }, () => deliver(txRef, atChapa)));
    expect(answers.every(({ status }) => status === 200)).toBe(true);
    expect(await statusOf(id)).toBe("paid");
    expect(await chairStock()).toEqual({ stock: 0, reserved: 0 });
    const { rows } = await pool.query("SELECT count(*) AS n FROM payment_messages");
    expect(rows[0].n).toBe(1);
  });

  it("ignores an old 'failed' that arrives after the success", async () => {
    const { id, txRef, atChapa } = await buyChair();
    atChapa.status = "success";
    await deliver(txRef, atChapa);
    await deliver(txRef, { ...atChapa, status: "failed/cancelled" }).expect(200);
    expect(await statusOf(id)).toBe("paid");
    // Even if Chapa's API itself showed an older state for a moment.
    atChapa.status = "failed/cancelled";
    await payments.checkReference(txRef);
    expect(await statusOf(id)).toBe("paid");
  });
});

describe("a payment that fails", () => {
  it("gives the stock back at once, and the shopper can try again", async () => {
    const { id, txRef, atChapa } = await buyChair();
    atChapa.status = "failed/cancelled";
    await deliver(txRef, atChapa);
    expect(await statusOf(id)).toBe("payment_failed");
    expect(await chairStock()).toEqual({ stock: 1, reserved: 0 });
    expect(atChapa.closed).toBe(true);

    const second = await openPage(id);
    expect(second.txRef).not.toBe(txRef);
    expect(await chairStock()).toEqual({ stock: 1, reserved: 1 });
    second.atChapa.status = "success";
    await deliver(second.txRef, second.atChapa);
    expect(await statusOf(id)).toBe("paid");
  });

  it("cannot be tried again when the goods are gone", async () => {
    const { id, txRef, atChapa } = await buyChair();
    atChapa.status = "failed/cancelled";
    await deliver(txRef, atChapa);
    await sellChairElsewhere();
    const { body } = await post(`/api/orders/${id}/payment`).expect(409);
    expect(body.error.code).toBe("items_unavailable");
    expect(await statusOf(id)).toBe("payment_failed");
  });

  it("can still succeed later: paid if the goods are there, refund if not", async () => {
    for (const [prepare, expected, payment] of [
      [async () => {}, "paid", "succeeded"],
      [sellChairElsewhere, "needs_refund", "refund_due"],
    ] as const) {
      await pool.query("UPDATE products SET stock = 1 WHERE slug = 'mustard-armchair'");
      const { id, txRef, atChapa } = await buyChair();
      atChapa.status = "failed/cancelled";
      await deliver(txRef, atChapa);
      await prepare();
      atChapa.status = "success";
      await deliver(txRef, atChapa);
      expect(await statusOf(id)).toBe(expected);
      expect(await paymentStatus(txRef)).toBe(payment);
    }
  });
});

describe("paying twice", () => {
  it("keeps one payment and marks the other for a refund", async () => {
    const first = await buyChair();
    first.atChapa.status = "failed/cancelled";
    await deliver(first.txRef, first.atChapa);
    const second = await openPage(first.id);
    first.atChapa.status = "success";
    second.atChapa.status = "success";
    await Promise.all([deliver(first.txRef, first.atChapa), deliver(second.txRef, second.atChapa)]);

    expect(await statusOf(first.id)).toBe("paid");
    expect([await paymentStatus(first.txRef), await paymentStatus(second.txRef)].sort()).toEqual(["refund_due", "succeeded"]);
    expect(await chairStock()).toEqual({ stock: 0, reserved: 0 });
  });

  it("stays paid when Chapa confirms the refund of the extra payment", async () => {
    const { id, txRef, atChapa } = await buyChair();
    atChapa.status = "success";
    await deliver(txRef, atChapa);
    const extra = await pool.query<{ tx_ref: string }>(
      `INSERT INTO payments (order_id, tx_ref, amount_minor, status, checkout_url) VALUES ($1, 'extra', 1890000, 'refund_due', 'x') RETURNING tx_ref`,
      [id],
    );
    fake.payments.set("extra", { ...atChapa, status: "refunded" });
    await payments.checkReference(extra.rows[0]!.tx_ref);
    expect(await statusOf(id)).toBe("paid");
    atChapa.status = "refunded";
    await payments.checkReference(txRef);
    expect(await statusOf(id)).toBe("refunded");
  });
});

describe("reconciliation", () => {
  it("finds a payment whose message got lost", async () => {
    const { id, atChapa } = await buyChair();
    atChapa.status = "success";
    expect(await payments.reconcile()).toBe(0);
    await makeDue();
    expect(await payments.reconcile()).toBe(1);
    expect(await statusOf(id)).toBe("paid");
    await makeDue();
    expect(await payments.reconcile()).toBe(0);
  });

  it("never asks twice about one payment when two servers run the job together", async () => {
    await pool.query("UPDATE products SET stock = 10 WHERE slug = 'mustard-armchair'");
    for (let n = 0; n < 6; n++) (await buyChair()).atChapa.status = "success";
    await makeDue();
    const [a, b] = await Promise.all([payments.reconcile(), payments.reconcile()]);
    expect(a + b).toBe(6);
    const { rows } = await pool.query("SELECT DISTINCT status, checks FROM payments");
    expect(rows).toEqual([{ status: "succeeded", checks: 1 }]);
  });

  it("waits longer each time, and works again after Chapa was down", async () => {
    const { id, txRef, atChapa } = await buyChair();
    const wait = async () =>
      (await pool.query("SELECT round(extract(epoch FROM next_check_at - now()) / 60)::int AS m FROM payments WHERE tx_ref = $1", [txRef])).rows[0].m;
    fake.failWith = 503;
    const waits: number[] = [];
    for (let round = 0; round < 8; round++) {
      await makeDue();
      await payments.reconcile();
      waits.push(await wait());
    }
    expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60, 60]);
    expect(await statusOf(id)).toBe("pending_payment");
    fake.failWith = undefined;
    atChapa.status = "success";
    await makeDue();
    await payments.reconcile();
    expect(await statusOf(id)).toBe("paid");
  });

  it("stops asking after a day", async () => {
    const { txRef } = await buyChair();
    await pool.query("UPDATE payments SET next_check_at = now(), created_at = now() - interval '25 hours'");
    await payments.reconcile();
    const { rows } = await pool.query("SELECT next_check_at FROM payments WHERE tx_ref = $1", [txRef]);
    expect(rows[0].next_check_at).toBeNull();
  });
});

describe("expiry", () => {
  it("asks Chapa before giving up, so a paid order is never ended", async () => {
    const { id, atChapa } = await buyChair();
    atChapa.status = "success";
    await makeLate();
    expect(await expireOrders(pool, payments)).toBe(0);
    expect(await statusOf(id)).toBe("paid");
  });

  it("closes the payment page of an order that ended", async () => {
    const { id, atChapa } = await buyChair();
    await makeLate();
    expect(await expireOrders(pool, payments)).toBe(1);
    expect(atChapa.closed).toBe(true);
    expect(await chairStock()).toEqual({ stock: 1, reserved: 0 });
    await post(`/api/orders/${id}/payment`).expect(409);
  });

  it("gives stock back even while Chapa is down, and repairs a late payment afterwards", async () => {
    const { id, txRef, atChapa } = await buyChair();
    atChapa.status = "success";
    fake.failWith = 500;
    await makeLate();
    expect(await expireOrders(pool, payments)).toBe(1);
    expect(await statusOf(id)).toBe("expired");
    // Not 200, so Chapa sends the message again, and the second time it works.
    await deliver(txRef, atChapa).expect(503);
    fake.failWith = undefined;
    await deliver(txRef, atChapa).expect(200);
    expect(await statusOf(id)).toBe("paid");
  });

  it("does not open a page for an order whose time is up but whose job has not run yet", async () => {
    const { id } = await buyChair();
    await makeLate();
    expect((await post(`/api/orders/${id}/payment`).expect(409)).body.error.code).toBe("not_payable");
  });
});

describe("order states", () => {
  it("never go backwards from paid, and end at refunded", () => {
    for (const to of ["pending_payment", "payment_failed", "expired"] as const) expect(canMove("paid", to)).toBe(false);
    for (const to of ["pending_payment", "paid", "needs_refund"] as const) expect(canMove("refunded", to)).toBe(false);
    expect(canMove("expired", "pending_payment")).toBe(false);
  });
});

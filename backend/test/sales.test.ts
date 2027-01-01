import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startSession } from "../src/auth/sessions.js";
import { withTransaction } from "../src/db/pool.js";
import { moveOrder } from "../src/orders/state.js";
import { Admissions } from "../src/sales/admission.js";
import { WaitingRoom } from "../src/sales/waiting-room.js";
import { expireOrders } from "../src/stock/expire-orders.js";
import { contact, createShopper, createTestApp, createTestPool, resetDatabase, testConfig } from "./helpers.js";

const pool = createTestPool(20);
const { app, payments } = createTestApp(pool);
const server = app.listen(0);
const api = request(server);
const mug = "plain-white-mug";
const PRICE = 20_000;

interface Shopper {
  id: number;
  cookie: string;
}
let admin: Shopper;
let productId: number;

beforeAll(() => new Promise<void>((resolve) => (server.listening ? resolve() : server.once("listening", () => resolve()))));
beforeEach(async () => {
  await resetDatabase(pool);
  const { rows } = await pool.query<{ id: number }>("UPDATE products SET stock = 100 WHERE slug = $1 RETURNING id", [mug]);
  productId = rows[0]!.id;
  admin = await createShopper(pool);
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
});
afterAll(async () => {
  server.close();
  await pool.end();
});

const get = (path: string, { cookie }: Shopper) => api.get(path).set("Cookie", cookie);
const post = (path: string, { cookie }: Shopper, body: object = {}) =>
  api.post(path).set("Origin", testConfig.WEB_ORIGIN).set("Cookie", cookie).send(body);
const shoppers = (count: number) => Promise.all(Array.from({ length: count }, () => createShopper(pool)));

const saleBody = (more: object = {}) => ({
  id: crypto.randomUUID(), productId, priceMinor: PRICE, quantity: 5, perCustomer: 1, admitPerMinute: 6000, minutes: 60, ...more,
});
async function createSale(more: object = {}): Promise<string> {
  const body = saleBody(more);
  await post("/api/admin/sales", admin, body).expect(201);
  return body.id;
}
/** The same account in another browser. */
const signInAgain = async ({ id }: Shopper): Promise<Shopper> => ({ id, cookie: `__Host-arada_session=${(await startSession(pool, id)).token}` });
const join = (sale: string, who: Shopper) => post(`/api/sales/${sale}/place`, who);
const placeOf = async (sale: string, who: Shopper) => (await get(`/api/sales/${sale}/place`, who).expect(200)).body;
const buy = (sale: string, who: Shopper, admission: string, options: { quantity?: number; key?: string; total?: number } = {}) => {
  const { quantity = 1, key = crypto.randomUUID(), total = PRICE * quantity } = options;
  return post(`/api/sales/${sale}/orders`, who, { quantity, contact, expectedTotalMinor: total, admission }).set("Idempotency-Key", key);
};

/** Asks until the shopper is let in, the way the page does, only faster. */
async function waitForTurn(sale: string, who: Shopper): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const place = await placeOf(sale, who);
    if (place.state === "admitted") return place.admission;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("never admitted");
}
async function joinAndWait(sale: string, who: Shopper): Promise<string> {
  await join(sale, who).expect(200);
  return waitForTurn(sale, who);
}
const counts = async (sale: string) =>
  (
    await pool.query(
      `SELECT s.taken, p.reserved, p.stock, (SELECT count(*) FROM orders WHERE sale_id = s.id AND stock_state <> 'released') AS orders
         FROM flash_sales s JOIN products p ON p.id = s.product_id WHERE s.id = $1`,
      [sale],
    )
  ).rows[0];
const over = (sale: string) => pool.query("UPDATE flash_sales SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 second' WHERE id = $1", [sale]);
const expireTurns = (sale: string) => pool.query("UPDATE sale_tickets SET admitted_until = now() - interval '1 second' WHERE sale_id = $1 AND admitted_until IS NOT NULL", [sale]);
/** A second server with its own memory. */
const otherServer = () => new WaitingRoom(pool, new Admissions(testConfig.CHAPA_SECRET_KEY));

describe("selling", () => {
  it("sells exactly 10 pieces to 200 shoppers who all want one at once", async () => {
    const sale = await createSale({ quantity: 10 });
    const everyone = await shoppers(200);
    await Promise.all(everyone.map((who) => join(sale, who).expect(200)));

    const results = await Promise.all(
      everyone.map(async (who) => {
        for (let i = 0; i < 60; i++) {
          const place = await placeOf(sale, who);
          if (place.state === "admitted") return (await buy(sale, who, place.admission)).status;
          if (place.sale.left === 0) return "nothing left";
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        return "timeout";
      }),
    );
    expect(results.filter((result) => result === 201)).toHaveLength(10);
    expect(results.filter((result) => result === "nothing left")).toHaveLength(190);
    expect(await counts(sale)).toEqual({ taken: 10, reserved: 10, stock: 100, orders: 10 });
  });

  it("never sells more than the sale has, even when every shopper is let in at once", async () => {
    const sale = await createSale({ quantity: 7, perCustomer: 3 });
    const everyone = await shoppers(40);
    await Promise.all(everyone.map((who) => join(sale, who).expect(200)));
    // Skips the queue's own limit on purpose, so that only the order code protects the pieces.
    await pool.query("UPDATE sale_tickets SET admitted_until = now() + interval '1 minute' WHERE sale_id = $1", [sale]);
    const answers = await Promise.all(
      everyone.map(async (who, index) => buy(sale, who, (await placeOf(sale, who)).admission, { quantity: (index % 3) + 1 })),
    );
    const sold = answers.filter(({ status }) => status === 201).reduce((sum, { body }) => sum + body.items[0].quantity, 0);
    expect(sold).toBe(7);
    expect(answers.filter(({ status }) => status !== 201).every(({ body }) => ["sale_short", "sale_sold_out"].includes(body.error.code))).toBe(true);
    expect((await counts(sale)).taken).toBe(7);
  });

  it("is protected by the database itself", async () => {
    const sale = await createSale();
    await expect(pool.query("UPDATE flash_sales SET taken = quantity + 1 WHERE id = $1", [sale])).rejects.toThrow(/flash_sales_taken_check/);
  });

  it("uses the price of the server and refuses any other total", async () => {
    const sale = await createSale();
    const [who] = await shoppers(1);
    const admission = await joinAndWait(sale, who!);
    expect((await buy(sale, who!, admission, { total: 100 }).expect(409)).body.error.code).toBe("price_changed");
    const { body } = await buy(sale, who!, admission).expect(201);
    expect(body.totalMinor).toBe(PRICE);
    expect(body.items[0].unitPriceMinor).toBe(PRICE);
  });

  it("gives a repeated request the first order, also at the same moment", async () => {
    const sale = await createSale({ perCustomer: 2 });
    const [who] = await shoppers(1);
    const admission = await joinAndWait(sale, who!);
    const key = crypto.randomUUID();
    const answers = await Promise.all([1, 2, 3, 4].map(() => buy(sale, who!, admission, { key })));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 200, 201]);
    expect(new Set(answers.map(({ body }) => body.id)).size).toBe(1);
    await expireTurns(sale);
    expect((await buy(sale, who!, admission, { key }).expect(200)).body.id).toBe(answers[0]!.body.id);
    expect((await counts(sale)).taken).toBe(1);
  });

  it("gives an unpaid piece to the next person in the queue", async () => {
    const sale = await createSale({ quantity: 1 });
    const [first, second] = await shoppers(2);
    await buy(sale, first!, await joinAndWait(sale, first!)).expect(201);
    await join(sale, second!).expect(200);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    // All pieces are on hold. The sale is not sold out yet, because the first shopper may not pay.
    expect(await placeOf(sale, second!)).toMatchObject({ state: "waiting", position: 1, sale: { left: 0, phase: "live" } });

    await pool.query("UPDATE orders SET expires_at = now() - interval '1 second'");
    expect(await expireOrders(pool, payments)).toBe(1);
    await buy(sale, second!, await waitForTurn(sale, second!)).expect(201);
    expect(await counts(sale)).toEqual({ taken: 1, reserved: 1, stock: 100, orders: 1 });
  });

  it("says sold out once everything is paid", async () => {
    const sale = await createSale({ quantity: 1 });
    const [first, second] = await shoppers(2);
    const { body } = await buy(sale, first!, await joinAndWait(sale, first!)).expect(201);
    await withTransaction(pool, (tx) => moveOrder(tx, body.id, "paid"));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect((await join(sale, second!).expect(409)).body.error.code).toBe("sale_sold_out");
  });

  it("lets normal orders and the sale share the shelf without selling a piece twice", async () => {
    const sale = await createSale({ quantity: 10 });
    await pool.query("UPDATE products SET stock = 10 WHERE id = $1", [productId]);
    const everyone = await shoppers(30);
    const { body: product } = await api.get(`/api/products/${mug}`);
    await Promise.all(everyone.slice(0, 15).map((who) => join(sale, who).expect(200)));
    await pool.query("UPDATE sale_tickets SET admitted_until = now() + interval '1 minute' WHERE sale_id = $1", [sale]);
    const answers = await Promise.all(
      everyone.map(async (who, index) =>
        index < 15
          ? buy(sale, who, (await placeOf(sale, who)).admission)
          : post("/api/orders", who, { items: [{ productId, quantity: 1 }], contact, expectedTotalMinor: product.priceMinor }).set("Idempotency-Key", crypto.randomUUID()),
      ),
    );
    expect(answers.filter(({ status }) => status === 201)).toHaveLength(10);
    expect(await counts(sale)).toMatchObject({ reserved: 10, stock: 10 });
  });
});

describe("the limit per customer", () => {
  it("holds for one order and for several", async () => {
    const sale = await createSale({ quantity: 20, perCustomer: 2 });
    const [who] = await shoppers(1);
    const first = await joinAndWait(sale, who!);
    expect((await buy(sale, who!, first, { quantity: 3 }).expect(409)).body.error.code).toBe("sale_limit");
    await buy(sale, who!, first, { quantity: 1 }).expect(201);
    const second = await joinAndWait(sale, who!);
    expect((await buy(sale, who!, second, { quantity: 2 }).expect(409)).body.error.code).toBe("sale_limit");
    await buy(sale, who!, second, { quantity: 1 }).expect(201);
    expect((await join(sale, who!).expect(409)).body.error.code).toBe("sale_limit");
  });

  it("also holds when an old order is paid late", async () => {
    const sale = await createSale({ quantity: 20, perCustomer: 1 });
    const [who] = await shoppers(1);
    const { body: old } = await buy(sale, who!, await joinAndWait(sale, who!)).expect(201);
    await withTransaction(pool, (tx) => moveOrder(tx, old.id, "payment_failed"));
    expect((await counts(sale)).taken).toBe(0);
    await buy(sale, who!, await joinAndWait(sale, who!)).expect(201);

    expect(await withTransaction(pool, (tx) => moveOrder(tx, old.id, "paid"))).toBe(false);
    expect((await post(`/api/orders/${old.id}/payment`, who!).expect(409)).body.error.code).toBe("items_unavailable");
    expect(await counts(sale)).toMatchObject({ taken: 1, orders: 1 });
  });
});

describe("the queue", () => {
  it("lets people in by the order in which they came, at the chosen speed", async () => {
    const sale = await createSale({ quantity: 50, admitPerMinute: 60 });
    const everyone = await shoppers(12);
    for (const who of everyone) await join(sale, who).expect(200);
    const admitted = async () => (await pool.query("SELECT user_id FROM sale_tickets WHERE admitted_until IS NOT NULL ORDER BY place")).rows.map(({ user_id }) => user_id);

    const room = otherServer();
    const start = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    await room.look(sale);
    const first = await admitted();
    expect(first).toEqual(everyone.slice(0, first.length).map(({ id }) => id));
    // One a second. The sale started a moment before the clock here, and the first may go in at once.
    expect(first.length).toBeGreaterThanOrEqual(3);
    expect(first.length).toBeLessThanOrEqual((Date.now() - start) / 1000 + 3);

    const next = everyone[first.length]!;
    expect(await placeOf(sale, next)).toMatchObject({ state: "waiting", position: expect.any(Number), askAgainSeconds: expect.any(Number) });
  });

  it("numbers places without gaps when many join on two servers", async () => {
    const sale = await createSale({ quantity: 50 });
    const everyone = await shoppers(100);
    const sessions = (await pool.query("SELECT user_id, id FROM sessions")).rows;
    const sessionOf = (who: Shopper) => sessions.find(({ user_id }) => user_id === who.id).id as string;
    const rooms = [otherServer(), otherServer()];
    // Everyone clicks twice, once on each server.
    await Promise.all(everyone.flatMap((who) => rooms.map((room) => room.join(sale, who.id, sessionOf(who)))));
    const { rows } = await pool.query("SELECT place FROM sale_tickets ORDER BY place");
    expect(rows.map(({ place }) => place)).toEqual(Array.from({ length: 100 }, (_, index) => index + 1));
  });

  it("does not give a second place to someone who joins again or from another browser", async () => {
    const sale = await createSale({ quantity: 1, admitPerMinute: 1 });
    const [first, who, last] = await shoppers(3);
    for (const shopper of [first!, who!, last!]) await join(sale, shopper).expect(200);
    const before = (await pool.query("SELECT place FROM sale_tickets WHERE user_id = $1", [who!.id])).rows;
    await join(sale, who!).expect(200);

    const phone = await signInAgain(who!);
    expect((await placeOf(sale, phone)).state).toBe("elsewhere");
    expect((await join(sale, phone).expect(200)).body.state).toBe("waiting");
    expect((await placeOf(sale, who!)).state).toBe("elsewhere");
    expect((await pool.query("SELECT place FROM sale_tickets WHERE user_id = $1", [who!.id])).rows).toEqual(before);
    expect((await pool.query("SELECT last_place FROM flash_sales")).rows[0].last_place).toBe(3);
  });

  it("never lets in more people than there are pieces, and gives a missed turn to the next", async () => {
    const sale = await createSale({ quantity: 2 });
    const everyone = await shoppers(4);
    for (const who of everyone) await join(sale, who).expect(200);
    await Promise.all(everyone.slice(0, 2).map((who) => waitForTurn(sale, who)));
    await Promise.all([otherServer().look(sale), otherServer().look(sale)]);
    expect((await placeOf(sale, everyone[2]!)).state).toBe("waiting");

    await expireTurns(sale);
    await Promise.all(everyone.slice(2).map((who) => waitForTurn(sale, who)));
    expect((await placeOf(sale, everyone[0]!)).state).toBe("missed");
    // Someone who missed it starts again at the end.
    await join(sale, everyone[0]!).expect(200);
    expect((await pool.query("SELECT place FROM sale_tickets WHERE user_id = $1", [everyone[0]!.id])).rows[0].place).toBe(5);
  });

  it("does not let two servers give the same turn twice", async () => {
    const sale = await createSale({ quantity: 3 });
    for (const who of await shoppers(10)) await join(sale, who).expect(200);
    await pool.query("UPDATE sale_tickets SET admitted_until = NULL; UPDATE flash_sales SET admitted_through = 0, next_admission_at = now() - interval '1 minute'");
    await Promise.all(Array.from({ length: 8 }, () => otherServer().look(sale)));
    expect((await pool.query("SELECT count(*) AS n FROM sale_tickets WHERE admitted_until IS NOT NULL")).rows[0].n).toBe(3);
  });

  it("asks the database once a second, however many shoppers look", async () => {
    const sale = await createSale();
    const room = otherServer();
    const before = pool.query.bind(pool);
    let queries = 0;
    pool.query = ((...args: Parameters<typeof before>) => (queries++, before(...args))) as typeof pool.query;
    try {
      await Promise.all(Array.from({ length: 500 }, () => room.look(sale)));
    } finally {
      pool.query = before;
    }
    expect(queries).toBe(1);
  });
});

describe("admissions", () => {
  let sale: string;
  let who: Shopper;
  let other: Shopper;
  let admission: string;
  beforeEach(async () => {
    sale = await createSale({ quantity: 20, perCustomer: 5 });
    [who, other] = (await shoppers(2)) as [Shopper, Shopper];
    admission = await joinAndWait(sale, who);
  });
  const codeOf = async (answer: ReturnType<typeof buy>) => {
    const { status, body } = await answer;
    return [status, body.error?.code];
  };

  it("refuses invented and changed ones", async () => {
    const [text, signature] = admission.split(".") as [string, string];
    const [saleId, userId, place, until] = JSON.parse(Buffer.from(text, "base64url").toString());
    const longer = Buffer.from(JSON.stringify([saleId, userId, place, until + 60_000])).toString("base64url");
    const wrongKey = new Admissions("another secret, not ours").issue({ saleId, userId, place, until }, crypto.randomUUID());
    for (const bad of ["", "x", ".", `${text}.`, `${longer}.${signature}`, `${text}.${signature.toLowerCase()}`, wrongKey]) {
      expect(await codeOf(buy(sale, who, bad))).toEqual([403, "bad_admission"]);
    }
    expect((await counts(sale)).taken).toBe(0);
  });

  it("works only for the shopper, the sign-in and the sale it was made for", async () => {
    expect(await codeOf(buy(sale, other, admission))).toEqual([403, "bad_admission"]);
    const phone = await signInAgain(who);
    expect(await codeOf(buy(sale, phone, admission))).toEqual([403, "bad_admission"]);
    await pool.query("UPDATE flash_sales SET ended_at = now() WHERE id = $1", [sale]);
    const second = await createSale();
    expect(await codeOf(buy(second, who, admission))).toEqual([403, "bad_admission"]);
  });

  it("stops working when the shopper continues in another browser", async () => {
    const phone = await signInAgain(who);
    const { body } = await join(sale, phone).expect(200);
    expect(body.state).toBe("admitted");
    expect(await codeOf(buy(sale, who, admission))).toEqual([409, "turn_over"]);
    await buy(sale, phone, body.admission).expect(201);
  });

  it("refuses late ones", async () => {
    await expireTurns(sale);
    expect(await codeOf(buy(sale, who, admission))).toEqual([409, "turn_over"]);
    const sessionId = (await pool.query("SELECT id FROM sessions WHERE user_id = $1", [who.id])).rows[0].id;
    const late = new Admissions(testConfig.CHAPA_SECRET_KEY).issue({ saleId: sale, userId: who.id, place: 1, until: Date.now() - 1 }, sessionId);
    expect(await codeOf(buy(sale, who, late))).toEqual([409, "turn_over"]);
  });

  it("works once, also when used many times at the same moment", async () => {
    const answers = await Promise.all(Array.from({ length: 8 }, () => buy(sale, who, admission)));
    expect(answers.filter(({ status }) => status === 201)).toHaveLength(1);
    expect(answers.filter(({ body }) => body.error?.code === "turn_over")).toHaveLength(7);
    expect((await counts(sale)).taken).toBe(1);
  });

  it("keeps the turn when the order itself was refused", async () => {
    await buy(sale, who, admission, { total: 1 }).expect(409);
    await buy(sale, who, admission).expect(201);
  });
});

describe("the time", () => {
  it("lets nobody join or look for a turn before the start", async () => {
    const sale = await createSale({ startsAt: new Date(Date.now() + 60_000).toISOString() });
    const [who] = await shoppers(1);
    expect((await join(sale, who!).expect(409)).body.error.code).toBe("sale_not_started");
    expect((await api.get(`/api/sales/${sale}`).expect(200)).body).toMatchObject({ phase: "upcoming", priceMinor: PRICE });
    expect((await api.get("/api/sales").expect(200)).body.items).toHaveLength(1);
  });

  it("refuses an order before the start and after the end, even with a turn", async () => {
    const sale = await createSale();
    const [who] = await shoppers(1);
    const admission = await joinAndWait(sale, who!);
    await pool.query("UPDATE flash_sales SET starts_at = now() + interval '1 minute' WHERE id = $1", [sale]);
    expect((await buy(sale, who!, admission).expect(409)).body.error.code).toBe("sale_not_started");
    await over(sale);
    expect((await buy(sale, who!, admission).expect(409)).body.error.code).toBe("sale_over");
    expect((await counts(sale)).taken).toBe(0);
    expect((await api.get("/api/sales").expect(200)).body.items).toEqual([]);
  });

  it("lets a held order be paid after the end, but not a failed one be started again", async () => {
    const sale = await createSale();
    const [first, second] = await shoppers(2);
    const held = (await buy(sale, first!, await joinAndWait(sale, first!)).expect(201)).body.id as string;
    const failed = (await buy(sale, second!, await joinAndWait(sale, second!)).expect(201)).body.id as string;
    await withTransaction(pool, (tx) => moveOrder(tx, failed, "payment_failed"));
    await over(sale);
    // 502: Chapa is not running in this test, so the request got past every check of ours.
    await post(`/api/orders/${held}/payment`, first!).expect(502);
    expect((await post(`/api/orders/${failed}/payment`, second!).expect(409)).body.error.code).toBe("sale_over");
    expect(await withTransaction(pool, (tx) => moveOrder(tx, held, "paid"))).toBe(true);
    expect(await counts(sale)).toMatchObject({ taken: 1, stock: 99, reserved: 0 });
  });
});

describe("the team", () => {
  it("is the only one who can see, create or end sales", async () => {
    const [who] = await shoppers(1);
    const sale = await createSale();
    await get("/api/admin/sales", who!).expect(403);
    await post("/api/admin/sales", who!, saleBody()).expect(403);
    await post(`/api/admin/sales/${sale}/end`, who!).expect(403);
    await api.get("/api/admin/sales").expect(401);
  });

  it("starts one sale for a double click, and never two at the same time for a product", async () => {
    const body = saleBody();
    await Promise.all([1, 2, 3].map(() => post("/api/admin/sales", admin, body).expect(201)));
    expect((await get("/api/admin/sales", admin)).body.items).toHaveLength(1);
    expect((await post("/api/admin/sales", admin, saleBody()).expect(409)).body.error.code).toBe("sale_overlaps");
    await post(`/api/admin/sales/${body.id}/end`, admin).expect(200);
    await post("/api/admin/sales", admin, saleBody()).expect(201);
  });

  it("cannot promise more than the shelf has, or a higher price", async () => {
    expect((await post("/api/admin/sales", admin, saleBody({ quantity: 101 })).expect(409)).body.error.code).toBe("not_enough_stock");
    expect((await post("/api/admin/sales", admin, saleBody({ priceMinor: 32_000 })).expect(409)).body.error.code).toBe("price_too_high");
    await post("/api/admin/sales", admin, saleBody({ productId: 9999 })).expect(404);
    await post("/api/admin/sales", admin, saleBody({ quantity: 0 })).expect(400);
  });

  it("ends a sale at once and sees the numbers", async () => {
    const sale = await createSale();
    const [who, late] = await shoppers(2);
    const { body } = await buy(sale, who!, await joinAndWait(sale, who!)).expect(201);
    await withTransaction(pool, (tx) => moveOrder(tx, body.id, "paid"));
    const admission = await joinAndWait(sale, late!);
    const { body: after } = await post(`/api/admin/sales/${sale}/end`, admin).expect(200);
    expect(after.items[0]).toMatchObject({ phase: "over", paid: 1, held: 0, joined: 2, waiting: 0 });
    expect((await buy(sale, late!, admission).expect(409)).body.error.code).toBe("sale_over");
  });

  it("needs a real sale", async () => {
    await api.get(`/api/sales/${crypto.randomUUID()}`).expect(404);
    await api.get("/api/sales/nonsense").expect(400);
    await post(`/api/admin/sales/${crypto.randomUUID()}/end`, admin).expect(404);
  });
});

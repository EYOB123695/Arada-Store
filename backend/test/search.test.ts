import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { refreshBoughtTogether } from "../src/catalogue/refresh.js";
import { withTransaction } from "../src/db/pool.js";
import { moveOrder } from "../src/orders/state.js";
import { contact, createShopper, createTestApp, createTestPool, resetDatabase, testConfig } from "./helpers.js";

const pool = createTestPool();
const api = request(createTestApp(pool).app);
beforeEach(() => resetDatabase(pool));
afterAll(() => pool.end());

async function search(text: string, more: object = {}): Promise<{ slugs: string[]; similar: boolean; total: number }> {
  const { body } = await api.get("/api/products").query({ search: text, ...more }).expect(200);
  return { slugs: body.items.map(({ slug }: { slug: string }) => slug), similar: body.similar, total: body.total };
}

describe("search", () => {
  it.each([
    ["honey", "raw-forest-honey"],
    ["HONEY", "raw-forest-honey"],
    ["mugs", "plain-white-mug"],
    ["backp", "field-backpack"],
    ["satchel leather", "buckled-leather-satchel"],
  ])("finds the words of %j in any form and order", async (text, slug) => {
    const found = await search(text);
    expect(found.slugs).toContain(slug);
    expect(found.similar).toBe(false);
  });

  it.each([
    ["hony", "raw-forest-honey"],
    ["cofee", "whole-bean-coffee-500g"],
    ["lether satchal", "buckled-leather-satchel"],
    ["bakpack", "field-backpack"],
    ["neclace", "stone-pendant-necklace"],
    ["armchiar", "mustard-armchair"],
  ])("understands the typo %j", async (text, slug) => {
    const found = await search(text);
    expect(found.slugs).toContain(slug);
    expect(found.similar).toBe(true);
  });

  it("puts a word in the name before the same word in the text", async () => {
    await pool.query("UPDATE products SET description = 'Goes well with honey.' WHERE slug = 'plain-white-mug'");
    expect((await search("honey")).slugs.slice(0, 2)).toEqual(["raw-forest-honey", "plain-white-mug"]);
  });

  it("finds a changed name at once", async () => {
    await pool.query("UPDATE products SET name = 'Zebra mug' WHERE slug = 'plain-white-mug'");
    expect((await search("zebra")).slugs).toEqual(["plain-white-mug"]);
  });

  it("returns nothing for nonsense, signs and very common words", async () => {
    for (const text of ["qqqqxyz", "%", "&|!()<>:*'", "\\", "the", "zz"]) expect((await search(text)).total).toBe(0);
  });

  it("treats signs as spaces and never as commands", async () => {
    expect((await search("honey & !coffee | 'mug")).total).toBe(0);
    expect((await search("honey:*)")).slugs).toContain("raw-forest-honey");
  });

  it("works together with category, sort and pages", async () => {
    const all = await search("leather", { sort: "price_asc" });
    expect(all.total).toBeGreaterThan(2);
    const pages = [];
    for (let offset = 0; offset < all.total; offset += 2) pages.push(...(await search("leather", { sort: "price_asc", limit: 2, offset })).slugs);
    expect(pages).toEqual(all.slugs);
    expect((await search("leather", { category: "jewellery" })).slugs).not.toContain("buckled-leather-satchel");
  });

  it("hides products that are not for sale, also from the typo search", async () => {
    await pool.query("UPDATE products SET is_active = false WHERE slug = 'raw-forest-honey'");
    expect((await search("honey")).slugs).not.toContain("raw-forest-honey");
    expect((await search("hony")).slugs).not.toContain("raw-forest-honey");
  });
});

describe("bought together", () => {
  async function buy(...slugs: string[]): Promise<string> {
    const { cookie } = await createShopper(pool);
    const { rows } = await pool.query<{ id: number; price: number }>("SELECT id, price_minor AS price FROM products WHERE slug = ANY($1)", [slugs]);
    const { body } = await api
      .post("/api/orders")
      .set({ Origin: testConfig.WEB_ORIGIN, Cookie: cookie, "Idempotency-Key": crypto.randomUUID() })
      .send({ items: rows.map(({ id }) => ({ productId: id, quantity: 1 })), contact, expectedTotalMinor: rows.reduce((sum, { price }) => sum + price, 0) })
      .expect(201);
    return body.id;
  }
  const pay = (id: string) => withTransaction(pool, (tx) => moveOrder(tx, id, "paid"));
  const together = async (slug: string): Promise<string[]> =>
    (await api.get(`/api/products/${slug}/bought-together`).expect(200)).body.items.map((item: { slug: string }) => item.slug);
  const [mug, coffee, honey, candle] = ["plain-white-mug", "whole-bean-coffee-500g", "raw-forest-honey", "glass-jar-candle"] as const;

  it("suggests what paid orders have in common, and ignores chance and unpaid orders", async () => {
    for (let n = 0; n < 3; n++) await pay(await buy(mug, coffee));
    await pay(await buy(mug, candle));
    for (let n = 0; n < 4; n++) await buy(mug, honey);
    expect(await together(mug)).toEqual([]);
    expect(await refreshBoughtTogether(pool)).toBe(true);
    expect(await together(mug)).toEqual([coffee]);
    expect(await together(coffee)).toEqual([mug]);
  });

  it("prefers a real pair over something that everybody buys", async () => {
    for (let n = 0; n < 2; n++) await pay(await buy(mug, candle));
    for (let n = 0; n < 3; n++) await pay(await buy(mug, honey));
    for (let n = 0; n < 9; n++) await pay(await buy(honey, coffee));
    await refreshBoughtTogether(pool);
    // Honey was bought with the mug more often, but honey is in nearly every order.
    expect(await together(mug)).toEqual([candle, honey]);
  });

  it("does not suggest what is sold out", async () => {
    for (let n = 0; n < 2; n++) await pay(await buy(mug, coffee));
    await refreshBoughtTogether(pool);
    await pool.query("UPDATE products SET stock = 0 WHERE slug = $1", [coffee]);
    expect(await together(mug)).toEqual([]);
  });

  it("is refreshed by one server at a time", async () => {
    const results = await Promise.all([1, 2, 3].map(() => refreshBoughtTogether(pool)));
    expect(results).toContain(true);
  });
});

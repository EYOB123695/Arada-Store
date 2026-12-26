import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/migrate.js";
import { createPool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";
import { createTestPool, resetDatabase, testConfig } from "./helpers.js";

const pool = createTestPool();
const api = request(createApp({ pool, config: testConfig }));

beforeAll(() => resetDatabase(pool));
afterAll(() => pool.end());

describe("products", () => {
  it("lists products with integer prices and a total", async () => {
    const { body } = await api.get("/api/products?limit=5").expect(200);
    expect(body.items).toHaveLength(5);
    expect(body.total).toBeGreaterThan(5);
    for (const item of body.items) expect(Number.isInteger(item.priceMinor)).toBe(true);
  });

  it("pages without repeating a product", async () => {
    const first = await api.get("/api/products?limit=10&offset=0");
    const second = await api.get("/api/products?limit=10&offset=10");
    const ids = [...first.body.items, ...second.body.items].map((item) => item.id);
    expect(new Set(ids).size).toBe(20);
  });

  it("filters by category and sorts by price", async () => {
    const { body } = await api.get("/api/products?category=leather&sort=price_asc").expect(200);
    expect(body.items.length).toBeGreaterThan(1);
    const prices = body.items.map((item: { priceMinor: number }) => item.priceMinor);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    for (const item of body.items) expect(item.category.slug).toBe("leather");
  });

  it("searches names and treats % as an ordinary character", async () => {
    const found = await api.get("/api/products").query({ search: "HONEY" }).expect(200);
    expect(found.body.items.map((item: { slug: string }) => item.slug)).toContain("raw-forest-honey");
    const wildcard = await api.get("/api/products").query({ search: "%" }).expect(200);
    expect(wildcard.body.total).toBe(0);
  });

  it("returns one product, and 404 for an unknown or hidden one", async () => {
    const { body } = await api.get("/api/products/raw-forest-honey").expect(200);
    expect(body).toMatchObject({ slug: "raw-forest-honey", currency: "ETB" });

    const missing = await api.get("/api/products/does-not-exist").expect(404);
    expect(missing.body.error.code).toBe("not_found");

    await pool.query("UPDATE products SET is_active = false WHERE slug = 'raw-forest-honey'");
    await api.get("/api/products/raw-forest-honey").expect(404);
    await pool.query("UPDATE products SET is_active = true WHERE slug = 'raw-forest-honey'");
  });

  it("counts products per category", async () => {
    const { body } = await api.get("/api/categories").expect(200);
    const all = await api.get("/api/products?limit=1");
    const sum = body.items.reduce((total: number, item: { productCount: number }) => total + item.productCount, 0);
    expect(sum).toBe(all.body.total);
  });
});

describe("errors", () => {
  it.each(["limit=0", "limit=1000", "limit=abc", "offset=-1", "sort=price", "category=Bad%20Slug"])(
    "rejects ?%s with the field name",
    async (query) => {
      const { body } = await api.get(`/api/products?${query}`).expect(400);
      expect(body.error.code).toBe("validation_failed");
      expect(body.error.details[0].field).toBe(query.split("=")[0]);
    },
  );

  it("uses the same shape for unknown routes, bad JSON and bad URLs", async () => {
    expect((await api.get("/api/nope").expect(404)).body.error.code).toBe("route_not_found");
    const badJson = await api.post("/api/products").set("Content-Type", "application/json").send("{oops").expect(400);
    expect(badJson.body.error.code).toBe("invalid_json");
    expect((await api.get("/api/products/%E0%A4%A").expect(400)).body.error.code).toBe("invalid_url");
  });
});

describe("health", () => {
  it("is ok when the database answers", async () => {
    const { body } = await api.get("/api/health").expect(200);
    expect(body.checks.database.status).toBe("ok");
  });

  it("reports 503 when the database is down, while staying alive and hiding the cause", async () => {
    const brokenPool = createPool("postgres://nobody:nothing@127.0.0.1:1/none");
    const broken = request(createApp({ pool: brokenPool, config: testConfig }));
    await broken.get("/api/health").expect(503);
    await broken.get("/api/health/live").expect(200);
    const { body } = await broken.get("/api/products").expect(500);
    expect(JSON.stringify(body)).not.toContain("ECONNREFUSED");
    await brokenPool.end();
  });
});

describe("database", () => {
  it("runs each migration once, also when two processes start together", async () => {
    expect(await Promise.all([migrate(pool), migrate(pool)])).toEqual([[], []]);
  });

  it("can seed again without duplicates and without resetting stock", async () => {
    const before = await pool.query("SELECT count(*) AS n FROM products");
    await pool.query("UPDATE products SET stock = 3 WHERE slug = 'raw-forest-honey'");
    await seed(pool);
    const after = await pool.query("SELECT count(*) AS n FROM products");
    const honey = await pool.query("SELECT stock FROM products WHERE slug = 'raw-forest-honey'");
    expect(after.rows[0].n).toBe(before.rows[0].n);
    expect(honey.rows[0].stock).toBe(3);
  });

  it("refuses negative stock and zero prices", async () => {
    await expect(pool.query("UPDATE products SET stock = -1")).rejects.toThrow(/products_(stock|reserved)_check/);
    await expect(pool.query("UPDATE products SET price_minor = 0")).rejects.toThrow(/price_minor_check/);
  });
});

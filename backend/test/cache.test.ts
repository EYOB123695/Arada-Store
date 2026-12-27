import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRedisCache, type Cache } from "../src/cache/cache.js";
import { createShopper, createTestApp, createTestPool, resetDatabase, testConfig } from "./helpers.js";

const redisUrl = process.env.TEST_REDIS_URL ?? "redis://localhost:6379";
const pool = createTestPool();
const open: Cache[] = [];

/** Each test has its own part of Redis, so tests never see each other's entries. */
async function connect(prefix = `test-${crypto.randomUUID()}`): Promise<Cache> {
  const cache = createRedisCache(redisUrl, prefix);
  open.push(cache);
  await vi.waitFor(() => expect(cache.status()).toBe("up"), 2_000);
  return cache;
}
beforeEach(() => resetDatabase(pool));
afterEach(async () => {
  await Promise.all(open.splice(0).map((cache) => cache.close()));
});
afterAll(() => pool.end());

describe("cache", () => {
  it("loads once, then answers from Redis, also for another server", async () => {
    const prefix = `test-${crypto.randomUUID()}`;
    const [one, two] = [await connect(prefix), await connect(prefix)];
    const load = vi.fn(() => Promise.resolve({ n: 1 }));
    expect(await one.remember("a", 60, load)).toEqual({ n: 1 });
    expect(await two.remember("a", 60, load)).toEqual({ n: 1 });
    expect(load).toHaveBeenCalledTimes(1);
    await two.forgetAll();
    await one.remember("a", 60, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("loads once when a hundred visitors ask at the same moment", async () => {
    const cache = await connect();
    const load = vi.fn(() => new Promise((resolve) => setTimeout(resolve, 20, "x")));
    await Promise.all(Array.from({ length: 100 }, () => cache.remember("a", 60, load)));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not keep an answer that was loaded before a change and saved after it", async () => {
    const cache = await connect();
    const slowOld = cache.remember("a", 60, async () => {
      await cache.forgetAll();
      return "old";
    });
    expect(await slowOld).toBe("old");
    expect(await cache.remember("a", 60, () => Promise.resolve("new"))).toBe("new");
  });

  it("does not keep errors", async () => {
    const cache = await connect();
    await expect(cache.remember("a", 60, () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(await cache.remember("a", 60, () => Promise.resolve("yes"))).toBe("yes");
  });
});

describe("without Redis", () => {
  it("answers from the database when nobody listens there", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const cache = createRedisCache("redis://127.0.0.1:1");
    open.push(cache);
    const api = request(createTestApp(pool, {}, cache).app);
    expect((await api.get("/api/products").expect(200)).body.total).toBe(29);
    const health = await api.get("/api/health").expect(200);
    expect(health.body.checks.cache.status).toBe("down");
    await cache.forgetAll();
    vi.restoreAllMocks();
  });

  it("stops waiting for a Redis that accepts connections but never answers", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let frozen = false;
    // A small go-between that we can freeze after the connection is made.
    const { hostname, port } = new URL(redisUrl);
    const { connect: dial } = await import("node:net");
    const server: Server = createServer((client) => {
      const redis = dial(Number(port || 6379), hostname);
      client.on("data", (data) => !frozen && redis.write(data)).on("close", () => redis.destroy()).on("error", () => {});
      redis.on("data", (data) => client.write(data)).on("error", () => {});
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const cache = createRedisCache(`redis://127.0.0.1:${(server.address() as AddressInfo).port}`, `test-${crypto.randomUUID()}`);
    open.push(cache);
    await vi.waitFor(() => expect(cache.status()).toBe("up"), 2_000);
    frozen = true;
    const start = performance.now();
    expect(await cache.remember("a", 60, () => Promise.resolve("from the database"))).toBe("from the database");
    expect(performance.now() - start).toBeLessThan(500);
    server.close();
    vi.restoreAllMocks();
  });
});

it("shows new stock in lists right after the team changes it", async () => {
  const api = request(createTestApp(pool, {}, await connect()).app);
  const admin = await createShopper(pool);
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
  const available = async () => (await api.get("/api/products?search=honey").expect(200)).body.items[0].available as number;
  const before = await available();
  await pool.query("UPDATE products SET stock = 1 WHERE slug = 'raw-forest-honey'");
  // Still the kept answer, which proves that the cache is really used.
  expect(await available()).toBe(before);
  const { rows } = await pool.query("SELECT id FROM products WHERE slug = 'raw-forest-honey'");
  await api
    .post(`/api/admin/stock/${rows[0].id}`)
    .set({ Origin: testConfig.WEB_ORIGIN, Cookie: admin.cookie })
    .send({ id: crypto.randomUUID(), change: 6, reason: "delivery" })
    .expect(200);
  expect(await available()).toBe(7);
});

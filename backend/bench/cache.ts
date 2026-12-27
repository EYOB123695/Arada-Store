import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.js";
import { createRedisCache, noCache, type Cache } from "../src/cache/cache.js";
import { createPool } from "../src/db/pool.js";
import { createPaymentService } from "../src/payments/service.js";

/**
 * Times the API over HTTP with and without Redis: 20 visitors at once, each search asked again and again.
 * Usage: DATABASE_URL=postgres://…/arada_bench REDIS_URL=redis://localhost:6379 npx tsx bench/cache.ts
 */
const url = process.env.DATABASE_URL ?? "";
if (!url.endsWith("_bench")) throw new Error("Refusing: the database name must end in _bench.");
const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
const SECONDS = 8;
const VISITORS = 20;
const words = ["cotton", "leather backpack", "red mug", "lamp", "wooden chair", "silver", "teapot", "gift", "scarf", "kitchen"];

const config = {
  WEB_ORIGIN: "http://bench.test", COOKIE_SECURE: false, TRUST_PROXY_HOPS: 0, HOLD_MINUTES: 30,
  CHAPA_BASE_URL: "http://127.0.0.1:1", CHAPA_SECRET_KEY: "not-used-here-000", CHAPA_WEBHOOK_SECRET: "not-used-here-000",
};
const pool = createPool(url);

async function measure(name: string, cache: Cache): Promise<void> {
  const app = createApp({ pool, cache, payments: createPaymentService(pool, config), config });
  const server = app.listen(0);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/products?limit=12&search=`;
  const times: number[] = [];
  let failed = 0;
  const end = performance.now() + SECONDS * 1000;
  await Promise.all(
    Array.from({ length: VISITORS }, async (_, visitor) => {
      for (let n = visitor; performance.now() < end; n++) {
        const start = performance.now();
        const response = await fetch(address + encodeURIComponent(words[n % words.length]!));
        await response.arrayBuffer();
        if (!response.ok) failed++;
        times.push(performance.now() - start);
      }
    }),
  );
  times.sort((a, b) => a - b);
  const at = (share: number) => times[Math.floor(times.length * share)]!.toFixed(1);
  console.log(`| ${name} | ${Math.round(times.length / SECONDS)} | ${at(0.5)} | ${at(0.95)} | ${failed} |`);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await cache.close();
}

console.log("| Setup | Requests per second | p50 ms | p95 ms | Failed |\n| --- | ---: | ---: | ---: | ---: |");
await measure("No cache", noCache);
await measure("With Redis", createRedisCache(redisUrl, `bench-${Date.now()}`));
await measure("Redis is down", createRedisCache("redis://127.0.0.1:1"));
await pool.end();

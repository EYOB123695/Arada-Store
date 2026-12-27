import { createPool, type Pool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";

export const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? "postgres://arada:arada@localhost:5432/arada_test";

export const testConfig = { WEB_ORIGIN: "http://shop.test", COOKIE_SECURE: true, TRUST_PROXY_HOPS: 1, CHAPA_BASE_URL: "http://127.0.0.1:1/v1", CHAPA_SECRET_KEY: "CHASECK_TEST-for-tests" };

export const createTestPool = (size = 10): Pool => createPool(testDatabaseUrl, size);

export async function resetDatabase(pool: Pool): Promise<void> {
  await pool.query("TRUNCATE orders, products, categories, users, sessions, rate_limits RESTART IDENTITY CASCADE");
  await seed(pool);
}

import { createApp } from "../src/app.js";
import { startSession } from "../src/auth/sessions.js";
import { noCache, type Cache } from "../src/cache/cache.js";
import { createPool, type Pool } from "../src/db/pool.js";
import { createPaymentService } from "../src/payments/service.js";
import { seed } from "../src/db/seed.js";

export const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? "postgres://arada:arada@localhost:5432/arada_test";

export const testConfig = { WEB_ORIGIN: "http://shop.test", COOKIE_SECURE: true, TRUST_PROXY_HOPS: 1, HOLD_MINUTES: 30, CHAPA_BASE_URL: "http://127.0.0.1:1/v1", CHAPA_SECRET_KEY: "CHASECK_TEST-for-tests", CHAPA_WEBHOOK_SECRET: "webhook-secret-for-tests" };

export const createTestPool = (size = 10): Pool => createPool(testDatabaseUrl, size);

export async function resetDatabase(pool: Pool): Promise<void> {
  await pool.query("TRUNCATE stock_changes, payment_messages, orders, products, categories, users, sessions, rate_limits RESTART IDENTITY CASCADE");
  await seed(pool);
}

/** The real app with test settings. */
export const createTestApp = (pool: Pool, overrides: Partial<typeof testConfig> = {}, cache: Cache = noCache) => {
  const config = { ...testConfig, ...overrides };
  const payments = createPaymentService(pool, config);
  return { app: createApp({ pool, cache, payments, config }), payments };
};

export const contact = { name: "Selam Bekele", phone: "0911234567", subCity: "Arada", addressLine: "Piassa, near the cinema" };

/** Creates a user with a live session directly in the database, without the slow password hash. */
export async function createShopper(pool: Pool, email = `${crypto.randomUUID()}@example.com`): Promise<{ id: number; cookie: string }> {
  const { rows } = await pool.query<{ id: number }>(
    "INSERT INTO users (email, name, password_hash) VALUES ($1, 'Test Shopper', 'none') RETURNING id",
    [email],
  );
  const id = rows[0]!.id;
  const { token } = await startSession(pool, id);
  return { id, cookie: `__Host-arada_session=${token}` };
}

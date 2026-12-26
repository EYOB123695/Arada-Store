import { createPool, type Pool } from "../src/db/pool.js";
import { seed } from "../src/db/seed.js";

export const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? "postgres://arada:arada@localhost:5432/arada_test";

export const createTestPool = (size = 10): Pool => createPool(testDatabaseUrl, size);

export async function resetDatabase(pool: Pool): Promise<void> {
  await pool.query("TRUNCATE products, categories RESTART IDENTITY CASCADE");
  await seed(pool);
}

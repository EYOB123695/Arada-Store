import { migrate } from "../src/db/migrate.js";
import { createPool } from "../src/db/pool.js";
import { testDatabaseUrl } from "./helpers.js";

export default async function setup() {
  if (!new URL(testDatabaseUrl).pathname.endsWith("_test")) {
    throw new Error("TEST_DATABASE_URL must name a database ending in _test, because the tests erase it.");
  }
  const pool = createPool(testDatabaseUrl);
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(pool);
  await pool.end();
}

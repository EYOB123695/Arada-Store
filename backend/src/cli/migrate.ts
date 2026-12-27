import { loadConfig } from "../config.js";
import { migrate } from "../db/migrate.js";
import { createPool } from "../db/pool.js";

const pool = createPool(loadConfig().DATABASE_URL);
try {
  const applied = await migrate(pool);
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is already up to date.");
} finally {
  await pool.end();
}

import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { seed } from "../db/seed.js";

const pool = createPool(loadConfig().DATABASE_URL);
try {
  const count = await seed(pool);
  console.log(`Seeded ${count.products} products in ${count.categories} categories.`);
} finally {
  await pool.end();
}

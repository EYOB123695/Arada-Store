import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";

const [email, role = "admin"] = process.argv.slice(2);
if (!email || (role !== "admin" && role !== "customer")) {
  console.error("Usage: npm run user:role -- <email> [admin|customer]");
  process.exit(1);
}

const pool = createPool(loadConfig().DATABASE_URL);
try {
  const { rowCount } = await pool.query("UPDATE users SET role = $2 WHERE lower(email) = lower($1)", [email, role]);
  if (!rowCount) {
    console.error("No account has this email. Register it in the shop first.");
    process.exitCode = 1;
  } else {
    console.log(`Role is now ${role}.`);
  }
} finally {
  await pool.end();
}

import type { Pool } from "../db/pool.js";
import { expireOrders } from "../stock/expire-orders.js";
import type { Job } from "./scheduler.js";

export const createJobs = (pool: Pool): Job[] => [
  { name: "expire-orders", everyMs: 15_000, run: () => expireOrders(pool) },
  { name: "delete-old-logins", everyMs: 60 * 60_000, run: () => deleteOldLogins(pool) },
];

async function deleteOldLogins(pool: Pool): Promise<void> {
  await pool.query("DELETE FROM sessions WHERE expires_at < now()");
  await pool.query("DELETE FROM rate_limits WHERE resets_at < now()");
}

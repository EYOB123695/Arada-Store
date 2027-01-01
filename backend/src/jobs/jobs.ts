import { refreshBoughtTogether } from "../catalogue/refresh.js";
import type { Pool } from "../db/pool.js";
import { deliverEvents, deleteOldDeliveries } from "../events/worker.js";
import type { PaymentService } from "../payments/service.js";
import { expireOrders } from "../stock/expire-orders.js";
import type { Job } from "./scheduler.js";

/** Its own function, because extra workers run only this job: see cli/worker.ts. */
export const deliveryJob = (pool: Pool): Job => ({ name: "deliver-events", everyMs: 5_000, run: () => deliverEvents(pool) });

export const createJobs = (pool: Pool, payments: PaymentService): Job[] => [
  { name: "expire-orders", everyMs: 15_000, run: () => expireOrders(pool, payments) },
  { name: "refresh-bought-together", everyMs: 10 * 60_000, run: () => refreshBoughtTogether(pool) },
  { name: "reconcile-payments", everyMs: 30_000, run: () => payments.reconcile() },
  deliveryJob(pool),
  { name: "delete-old-deliveries", everyMs: 60 * 60_000, run: () => deleteOldDeliveries(pool) },
  { name: "delete-old-logins", everyMs: 60 * 60_000, run: () => deleteOldLogins(pool) },
];

async function deleteOldLogins(pool: Pool): Promise<void> {
  await pool.query("DELETE FROM sessions WHERE expires_at < now()");
  await pool.query("DELETE FROM rate_limits WHERE resets_at < now()");
}

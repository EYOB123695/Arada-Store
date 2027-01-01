import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { deliveryJob } from "../jobs/jobs.js";
import { startJobs } from "../jobs/scheduler.js";
import { log } from "../observability/log.js";

// The API handles order events by itself. This starts one more worker, in its own process.
const config = loadConfig();
const pool = createPool(config.DATABASE_URL, 2);
const jobs = startJobs([deliveryJob(pool)]);
log.info("worker for order events is running");

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void jobs.stop().then(() => pool.end()).then(() => process.exit(0)));
}

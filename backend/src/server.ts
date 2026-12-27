import { createApp } from "./app.js";
import { createRedisCache, noCache } from "./cache/cache.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { createJobs } from "./jobs/jobs.js";
import { startJobs } from "./jobs/scheduler.js";
import { createPaymentService } from "./payments/service.js";

const config = loadConfig();
const pool = createPool(config.DATABASE_URL, config.DATABASE_POOL_SIZE);
const cache = config.REDIS_URL ? createRedisCache(config.REDIS_URL) : noCache;
const payments = createPaymentService(pool, config);
const server = createApp({ pool, cache, payments, config }).listen(config.PORT, (error) => {
  if (error) throw error;
  console.log(`API listening on port ${config.PORT}`);
});

const jobs = startJobs(createJobs(pool, payments));

let stopping = false;
function shutDown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, finishing open requests`);
  // Give up after 10 seconds, so a stuck request cannot block a deployment.
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(() => void jobs.stop().then(() => Promise.all([pool.end(), cache.close()])).then(() => process.exit(0)));
}
process.on("SIGTERM", () => shutDown("SIGTERM"));
process.on("SIGINT", () => shutDown("SIGINT"));

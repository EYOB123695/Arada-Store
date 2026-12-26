import { Router } from "express";
import type { Cache } from "../cache/cache.js";
import type { Pool } from "../db/pool.js";

export function healthRoutes(pool: Pool, cache: Cache): Router {
  const router = Router();

  // Is the process alive? Must not depend on the database, or a database outage would restart every container.
  router.get("/live", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Can this instance serve traffic now?
  router.get("/", async (_req, res) => {
    const startedAt = performance.now();
    try {
      await pool.query("SELECT 1");
      res.json({
        status: "ok",
        checks: {
          database: { status: "ok", latencyMs: Math.round(performance.now() - startedAt) },
          // Only a note. Without the cache the shop is slower, but it works, so this must not take the server away.
          cache: { status: cache.status() },
        },
      });
    } catch {
      res.status(503).json({ status: "unavailable", checks: { database: { status: "down" } } });
    }
  });

  return router;
}

import { withTransaction, type Pool } from "../db/pool.js";

const REFRESH_LOCK = 7_002;

/** Counts again what is bought together. Returns false when another server is already doing it. */
export function refreshBoughtTogether(pool: Pool): Promise<boolean> {
  return withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ mine: boolean }>("SELECT pg_try_advisory_xact_lock($1) AS mine", [REFRESH_LOCK]);
    if (!rows[0]?.mine) return false;
    // CONCURRENTLY lets shoppers read the old result until the new one is complete.
    await tx.query("REFRESH MATERIALIZED VIEW CONCURRENTLY bought_together");
    return true;
  });
}

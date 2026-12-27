import pg from "pg";
import { log } from "../observability/log.js";

// COUNT and SUM return bigint, which pg gives back as text. Our values stay far below 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

export type Pool = pg.Pool;
/** Anything that can run a query: the pool, or one client inside a transaction. */
export type Db = Pick<pg.Pool, "query">;

export function createPool(connectionString: string, max = 10): Pool {
  const pool = new pg.Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 10_000,
  });
  // An idle connection can drop (for example when PostgreSQL restarts). Without this it would crash the process.
  pool.on("error", (error) => log.error({ err: error }, "idle database connection failed"));
  return pool;
}

export async function withTransaction<T>(pool: Pool, work: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch((rollbackError: Error) => {
      broken = rollbackError;
    });
    throw error;
  } finally {
    // Passing an error tells the pool to throw the connection away instead of reusing it.
    client.release(broken);
  }
}

import { withTransaction, type Pool } from "../db/pool.js";
import { releaseStock } from "./stock.js";

/** Ends unpaid orders whose time is up and gives their stock back. Returns how many. */
export async function expireOrders(pool: Pool): Promise<number> {
  let expired = 0;
  // One order per transaction, so a long list never holds many locks at once.
  while (await expireNext(pool)) expired++;
  return expired;
}

function expireNext(pool: Pool): Promise<boolean> {
  return withTransaction(pool, async (tx) => {
    // SKIP LOCKED: several servers can run this job together, and an order that is being paid
    // for at this very moment is left alone.
    const { rows } = await tx.query<{ id: string }>(
      `SELECT id FROM orders WHERE status = 'pending_payment' AND expires_at < now()
        ORDER BY expires_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
    );
    const order = rows[0];
    if (!order) return false;
    await releaseStock(tx, order.id, "expired");
    return true;
  });
}

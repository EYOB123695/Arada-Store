import { withTransaction, type Pool } from "../db/pool.js";
import { moveOrder } from "../orders/state.js";
import type { PaymentService } from "../payments/service.js";

/** Ends unpaid orders whose time is up and gives their stock back. Returns how many. */
export async function expireOrders(pool: Pool, payments: Pick<PaymentService, "checkOrder" | "closePages">): Promise<number> {
  const { rows } = await pool.query<{ id: string }>(
    "SELECT id FROM orders WHERE status = 'pending_payment' AND expires_at < now() ORDER BY expires_at LIMIT 100",
  );
  let expired = 0;
  let chapaAnswers = true;
  for (const { id } of rows) {
    // Maybe the money is there and we were not told. When Chapa is down we do not wait for it:
    // the stock goes back, and a payment that shows up later is handled as a late one.
    if (chapaAnswers) chapaAnswers = await payments.checkOrder(id);
    if (await expireOrder(pool, id)) {
      expired++;
      if (chapaAnswers) await payments.closePages(id);
    }
  }
  return expired;
}

function expireOrder(pool: Pool, id: string): Promise<boolean> {
  return withTransaction(pool, async (tx) => {
    // SKIP LOCKED: several servers can run this job together, and an order that is being paid
    // for at this very moment is left alone.
    const { rowCount } = await tx.query(
      "SELECT 1 FROM orders WHERE id = $1 AND status = 'pending_payment' AND expires_at < now() FOR UPDATE SKIP LOCKED",
      [id],
    );
    return Boolean(rowCount) && moveOrder(tx, id, "expired");
  });
}

import { randomBytes } from "node:crypto";
import type { User } from "../auth/sessions.js";
import { withTransaction, type Pool } from "../db/pool.js";
import { ApiError } from "../http/errors.js";
import type { Order } from "../orders/repository.js";
import { holdStock, sellStock } from "../stock/stock.js";
import { ChapaError, type ChapaClient } from "./chapa.js";

// After this time a "starting" payment belongs to a server that stopped half-way.
const START_TIMEOUT = "30 seconds";

interface Payment {
  id: string;
  orderId: string;
  txRef: string;
  amountMinor: number;
}

export class PaymentService {
  constructor(
    private readonly pool: Pool,
    private readonly chapa: ChapaClient,
    private readonly shopUrl: string,
  ) {}

  async start(order: Order, user: User): Promise<{ checkoutUrl: string }> {
    const claim = await this.claim(order.id);
    if ("checkoutUrl" in claim) return claim;

    // The call to Chapa is outside the transaction, so a slow answer never holds a database lock.
    try {
      const { checkoutUrl } = await this.chapa.createPayment({
        txRef: claim.txRef,
        amountMinor: claim.amountMinor,
        email: user.email,
        name: order.contact.name,
        phone: order.contact.phone,
        returnUrl: `${this.shopUrl}/checkout/success?order=${order.id}`,
      });
      await this.pool.query("UPDATE payments SET status = 'open', checkout_url = $2, updated_at = now() WHERE id = $1", [claim.id, checkoutUrl]);
      return { checkoutUrl };
    } catch (error) {
      await this.pool.query("UPDATE payments SET status = 'failed', updated_at = now() WHERE id = $1 AND status = 'starting'", [claim.id]);
      if (!(error instanceof ChapaError)) throw error;
      console.error(error.message);
      throw new ApiError(502, "payment_unavailable", "The payment page did not open. Your order is saved and you have not been charged. Try again.");
    }
  }

  /** Reuses the open payment, or reserves the right to create the next one. */
  private claim(orderId: string): Promise<Payment | { checkoutUrl: string }> {
    return withTransaction(this.pool, async (tx) => {
      // Locking the order means only one request at a time can decide.
      const order = await tx.query<{ status: string; totalMinor: number }>(
        `SELECT status, total_minor AS "totalMinor" FROM orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const { status, totalMinor } = order.rows[0]!;
      if (status !== "pending_payment") throw new ApiError(409, "not_payable", "This order cannot be paid any more.");

      const latest = await tx.query<{ status: string; checkoutUrl: string | null; stale: boolean }>(
        `SELECT status, checkout_url AS "checkoutUrl", created_at < now() - $2::interval AS stale
           FROM payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [orderId, START_TIMEOUT],
      );
      const payment = latest.rows[0];
      if (payment?.status === "open" && payment.checkoutUrl) return { checkoutUrl: payment.checkoutUrl };
      if (payment?.status === "starting" && !payment.stale) {
        throw new ApiError(409, "payment_starting", "The payment page is already opening. Wait a moment.");
      }

      const inserted = await tx.query<Payment>(
        `INSERT INTO payments (order_id, tx_ref, amount_minor) VALUES ($1, $2, $3)
         RETURNING id, order_id AS "orderId", tx_ref AS "txRef", amount_minor AS "amountMinor"`,
        // A new reference each time, because Chapa refuses one that was used before.
        [orderId, `arada-${randomBytes(12).toString("hex")}`, totalMinor],
      );
      return inserted.rows[0]!;
    });
  }

  /** Verifies every open payment of an order. */
  async checkOrder(orderId: string): Promise<void> {
    const { rows } = await this.pool.query<Payment>(
      `SELECT id, order_id AS "orderId", tx_ref AS "txRef", amount_minor AS "amountMinor"
         FROM payments WHERE order_id = $1 AND status = 'open'`,
      [orderId],
    );
    for (const payment of rows) {
      try {
        await this.settle(payment);
      } catch (error) {
        // Not knowing is not a failure. The order simply stays unpaid until a later check.
        if (!(error instanceof ChapaError)) throw error;
        console.error(error.message);
      }
    }
  }

  private async settle(payment: Payment): Promise<void> {
    const report = await this.chapa.verify(payment.txRef);
    if (report.state === "pending") return;
    if (report.state === "failed") {
      await this.pool.query("UPDATE payments SET status = 'failed', updated_at = now() WHERE id = $1 AND status = 'open'", [payment.id]);
      return;
    }
    if (report.txRef !== payment.txRef || report.currency !== "ETB" || report.amountMinor !== payment.amountMinor) {
      console.error(`Payment ${payment.txRef} does not match its order, so it was not accepted`);
      return;
    }
    await withTransaction(this.pool, async (tx) => {
      const { rows } = await tx.query<{ status: string }>("SELECT status FROM orders WHERE id = $1 FOR UPDATE", [payment.orderId]);
      const status = rows[0]!.status;
      await tx.query("UPDATE payments SET status = 'succeeded', updated_at = now() WHERE id = $1", [payment.id]);
      if (status !== "pending_payment" && status !== "expired") return;

      // The money can arrive after the time was up. Then the stock may still be there, or someone else has it.
      const hasStock = status === "pending_payment" || (await holdStock(tx, payment.orderId));
      if (hasStock) await sellStock(tx, payment.orderId);
      else await tx.query("UPDATE orders SET status = 'needs_refund', updated_at = now() WHERE id = $1", [payment.orderId]);
    });
  }
}

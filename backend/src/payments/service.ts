import { randomBytes } from "node:crypto";
import type { User } from "../auth/sessions.js";
import type { Config } from "../config.js";
import { withTransaction, type Db, type Pool } from "../db/pool.js";
import { ApiError, notFound } from "../http/errors.js";
import { log } from "../observability/log.js";
import type { Order } from "../orders/repository.js";
import { canMove, lockOrder, moveOrder, type OrderStatus } from "../orders/state.js";
import { ChapaClient, ChapaError, type PaymentReport } from "./chapa.js";

// After this time a "starting" payment belongs to a server that stopped half-way.
const START_TIMEOUT = "30 seconds";
// Chapa's own payment pages close after an hour at most. A day leaves room for slow banks.
const STOP_ASKING_AFTER = "24 hours";

type PaymentStatus = "starting" | "open" | "failed" | "succeeded" | "refund_due" | "refunded";

interface Payment {
  id: string;
  orderId: string;
  txRef: string;
  amountMinor: number;
}

type PaymentConfig = Pick<Config, "CHAPA_BASE_URL" | "CHAPA_SECRET_KEY" | "WEB_ORIGIN" | "HOLD_MINUTES">;

export function createPaymentService(pool: Pool, config: PaymentConfig): PaymentService {
  const chapa = new ChapaClient({ baseUrl: config.CHAPA_BASE_URL, secretKey: config.CHAPA_SECRET_KEY });
  return new PaymentService(pool, chapa, { shopUrl: config.WEB_ORIGIN, holdMinutes: config.HOLD_MINUTES });
}

const PAYMENT_COLUMNS = `id, order_id AS "orderId", tx_ref AS "txRef", amount_minor AS "amountMinor"`;

export class PaymentService {
  constructor(
    private readonly pool: Pool,
    private readonly chapa: ChapaClient,
    private readonly options: { shopUrl: string; holdMinutes: number },
  ) {}

  /** Opens a payment page for an order, or returns the one that is already open. */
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
        returnUrl: `${this.options.shopUrl}/checkout/success?order=${order.id}`,
      });
      await this.pool.query(
        `UPDATE payments SET status = 'open', checkout_url = $2, next_check_at = now() + interval '1 minute', updated_at = now()
          WHERE id = $1`,
        [claim.id, checkoutUrl],
      );
      return { checkoutUrl };
    } catch (error) {
      await this.pool.query("UPDATE payments SET status = 'failed', updated_at = now() WHERE id = $1 AND status = 'starting'", [claim.id]);
      if (!(error instanceof ChapaError)) throw error;
      log.error({ err: error }, "payment page did not open");
      throw new ApiError(502, "payment_unavailable", "The payment page did not open. Your order is saved and you have not been charged. Try again.");
    }
  }

  /** Reuses the open payment, or reserves the right to create the next one. */
  private claim(orderId: string): Promise<Payment | { checkoutUrl: string }> {
    return withTransaction(this.pool, async (tx) => {
      // Locking the order means only one request at a time can decide.
      const status = await lockOrder(tx, orderId);
      if (status === "payment_failed") {
        // The price of a sale ends with the sale. An order that still holds its pieces can be paid as usual.
        const { rows: over } = await tx.query(
          "SELECT 1 FROM orders o JOIN flash_sales s ON s.id = o.sale_id WHERE o.id = $1 AND (s.ended_at IS NOT NULL OR s.ends_at <= now())",
          [orderId],
        );
        if (over.length) throw new ApiError(409, "sale_over", "The sale is over, so this order cannot be paid any more.");
        const held = await moveOrder(tx, orderId, "pending_payment", { holdMinutes: this.options.holdMinutes });
        if (!held) throw new ApiError(409, "items_unavailable", "Something in this order was sold in the meantime. Please order again from your cart.");
      } else if (status !== "pending_payment") {
        throw new ApiError(409, "not_payable", "This order cannot be paid any more.");
      }
      const { rows } = await tx.query<{ totalMinor: number; late: boolean }>(
        `SELECT total_minor AS "totalMinor", expires_at < now() AS late FROM orders WHERE id = $1`,
        [orderId],
      );
      const { totalMinor, late } = rows[0]!;
      if (late) throw new ApiError(409, "not_payable", "This order cannot be paid any more.");

      const latest = await tx.query<{ status: PaymentStatus; checkoutUrl: string | null; stale: boolean }>(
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
        `INSERT INTO payments (order_id, tx_ref, amount_minor) VALUES ($1, $2, $3) RETURNING ${PAYMENT_COLUMNS}`,
        // A new reference each time, because Chapa refuses one that was used before.
        [orderId, `arada-${randomBytes(12).toString("hex")}`, totalMinor],
      );
      return inserted.rows[0]!;
    });
  }

  /** Asks Chapa about the open payments of an order. Returns false when Chapa did not answer. */
  async checkOrder(orderId: string): Promise<boolean> {
    const { rows } = await this.pool.query<Payment>(
      `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE order_id = $1 AND status = 'open'`,
      [orderId],
    );
    let answered = true;
    for (const payment of rows) answered = (await this.check(payment)) && answered;
    return answered;
  }

  /** Asks Chapa about one payment, whatever we believed about it before. Returns false when Chapa did not answer. */
  async checkReference(txRef: string): Promise<boolean> {
    const { rows } = await this.pool.query<Payment>(`SELECT ${PAYMENT_COLUMNS} FROM payments WHERE tx_ref = $1`, [txRef]);
    if (rows[0]) return this.check(rows[0]);
    log.warn("a message from Chapa is about a payment we do not know");
    return true;
  }

  /**
   * Finds payments we have not heard about, for example because a message got lost, and asks Chapa.
   * The waiting time doubles after each check, up to an hour.
   */
  async reconcile(limit = 20): Promise<number> {
    // Moving next_check_at first means another server running the same job picks other rows.
    const { rows } = await this.pool.query<Payment>(
      `UPDATE payments SET checks = checks + 1,
              next_check_at = CASE WHEN created_at > now() - $2::interval
                                   THEN now() + least(interval '1 minute' * power(2, checks), interval '1 hour') END
        WHERE id IN (SELECT id FROM payments WHERE next_check_at <= now()
                      ORDER BY next_check_at LIMIT $1 FOR UPDATE SKIP LOCKED)
        RETURNING ${PAYMENT_COLUMNS}`,
      [limit, STOP_ASKING_AFTER],
    );
    for (const payment of rows) {
      // When Chapa is down there is no point in asking about the rest. They come back in a later round.
      if (!(await this.check(payment))) break;
    }
    return rows.length;
  }

  /** Closes the payment pages of an order that is over, so nobody pays for it by accident. */
  async closePages(orderId: string): Promise<void> {
    const { rows } = await this.pool.query<{ txRef: string }>(
      `SELECT tx_ref AS "txRef" FROM payments WHERE order_id = $1 AND status IN ('open', 'failed') AND checkout_url IS NOT NULL`,
      [orderId],
    );
    // Best effort. If it does not work, a late payment is still handled correctly.
    await Promise.all(rows.map(({ txRef }) => this.chapa.cancel(txRef).catch((error: unknown) => log.warn({ err: error, txRef }, "payment page could not be closed"))));
  }

  private async check(payment: Payment): Promise<boolean> {
    let report: PaymentReport;
    try {
      report = await this.chapa.verify(payment.txRef);
    } catch (error) {
      if (!(error instanceof ChapaError)) throw error;
      // Not knowing is not a failure. Nothing changes until Chapa answers.
      log.warn({ err: error, txRef: payment.txRef }, "Chapa did not answer");
      return false;
    }
    if (report.state === "pending") return true;
    const orderIsOver = await withTransaction(this.pool, (tx) => this.apply(tx, payment, report));
    if (orderIsOver) await this.closePages(payment.orderId);
    return true;
  }

  /**
   * Brings our records in line with Chapa's answer. Safe to repeat and safe in any order, because it
   * compares Chapa's answer with what is stored now, under a lock. Returns true when the order just failed.
   */
  private async apply(tx: Db, payment: Payment, report: Exclude<PaymentReport, { state: "pending" }>): Promise<boolean> {
    const orderStatus = await lockOrder(tx, payment.orderId);
    const { rows } = await tx.query<{ status: PaymentStatus }>("SELECT status FROM payments WHERE id = $1", [payment.id]);
    const known = rows[0]!.status;

    if (report.state === "failed") {
      // A "failed" message that arrives after the success is old news.
      if (known !== "open") return false;
      await this.savePayment(tx, payment.id, "failed");
      if (orderStatus !== "pending_payment" || (await this.hasOpenPayment(tx, payment.orderId))) return false;
      await moveOrder(tx, payment.orderId, "payment_failed");
      return true;
    }

    if (report.state === "refunded") {
      if (known !== "refunded") await this.recordRefund(tx, payment, known, orderStatus);
      return false;
    }

    if (known === "succeeded" || known === "refund_due" || known === "refunded") return false;
    if (report.txRef !== payment.txRef || report.currency !== "ETB" || report.amountMinor !== payment.amountMinor) {
      log.error({ txRef: payment.txRef }, "payment has the wrong amount, currency or reference, a person must look at it");
      await this.savePayment(tx, payment.id, "refund_due", report.reference);
      if (canMove(orderStatus, "needs_refund")) await moveOrder(tx, payment.orderId, "needs_refund");
      return false;
    }
    const accepted = await this.acceptMoney(tx, payment.orderId, orderStatus);
    await this.savePayment(tx, payment.id, accepted ? "succeeded" : "refund_due", report.reference);
    return false;
  }

  /** For a refund that a person made in the Chapa dashboard. Returns the id of the order. */
  markRefunded(paymentId: string, actorId: number): Promise<string> {
    return withTransaction(this.pool, async (tx) => {
      const found = await tx.query<{ orderId: string }>(`SELECT order_id AS "orderId" FROM payments WHERE id = $1`, [paymentId]);
      const orderId = found.rows[0]?.orderId;
      if (!orderId) throw notFound("Payment");
      const orderStatus = await lockOrder(tx, orderId);
      // Read again now that nobody else can change it.
      const { rows } = await tx.query<{ status: PaymentStatus }>("SELECT status FROM payments WHERE id = $1", [paymentId]);
      const known = rows[0]!.status;
      if (known === "refunded") return orderId;
      if (known !== "refund_due" && known !== "succeeded") {
        throw new ApiError(409, "nothing_to_refund", "No money arrived with this payment, so there is nothing to refund.");
      }
      await this.recordRefund(tx, { id: paymentId, orderId }, known, orderStatus, actorId);
      return orderId;
    });
  }

  private async recordRefund(tx: Db, payment: Pick<Payment, "id" | "orderId">, known: PaymentStatus, orderStatus: OrderStatus, actorId?: number) {
    await this.savePayment(tx, payment.id, "refunded");
    // After a double payment only the extra one goes back, and the order goes on as normal.
    const { rowCount: stillOwed } = await tx.query("SELECT 1 FROM payments WHERE order_id = $1 AND status = 'refund_due' LIMIT 1", [payment.orderId]);
    const isOver = known === "succeeded" || (orderStatus === "needs_refund" && !stillOwed);
    if (isOver && canMove(orderStatus, "refunded")) await moveOrder(tx, payment.orderId, "refunded", { actorId });
  }

  /** Returns false when the money must go back. */
  private async acceptMoney(tx: Db, orderId: string, status: OrderStatus): Promise<boolean> {
    // Another payment already bought this order.
    if (status !== "pending_payment" && status !== "payment_failed" && status !== "expired") return false;
    if (await moveOrder(tx, orderId, "paid")) return true;
    // The money came after we let the stock go, and someone else has it now.
    await moveOrder(tx, orderId, "needs_refund");
    return false;
  }

  private async hasOpenPayment(tx: Db, orderId: string): Promise<boolean> {
    const { rowCount } = await tx.query("SELECT 1 FROM payments WHERE order_id = $1 AND status IN ('starting', 'open') LIMIT 1", [orderId]);
    return Boolean(rowCount);
  }

  private async savePayment(tx: Db, id: string, status: PaymentStatus, reference: string | null = null): Promise<void> {
    await tx.query(
      // A failed payment is looked at again for a while: on Chapa's page people can try once more.
      `UPDATE payments SET status = $2, chapa_reference = coalesce($3, chapa_reference), updated_at = now(),
              next_check_at = CASE WHEN $2 = 'failed' THEN now() + interval '10 minutes' END
        WHERE id = $1`,
      [id, status, reference],
    );
  }
}

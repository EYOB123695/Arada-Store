import { createHmac, randomBytes } from "node:crypto";
import express, { type Express } from "express";

/**
 * A stand-in for Chapa, for tests and local use only. It follows the public documentation:
 * https://developer.chapa.co. It has never been compared with the real service.
 */
export interface FakePayment {
  amount: string;
  currency: string;
  returnUrl: string;
  status: "pending" | "success" | "failed/cancelled" | "refunded";
  reference: string;
  /** The payment page was cancelled through the API. */
  closed?: boolean;
}

export interface FakeChapa {
  app: Express;
  payments: Map<string, FakePayment>;
  /** Set to make the next calls fail with this HTTP status. */
  failWith: number | undefined;
}

export interface FakeChapaOptions {
  publicUrl: string;
  secretKey: string;
  /** Where to send messages about payments, like the webhook setting in the dashboard. */
  webhook?: { url: string; secret: string };
}

export function createFakeChapa({ publicUrl, secretKey, webhook }: FakeChapaOptions): FakeChapa {
  const app = express();
  const payments = new Map<string, FakePayment>();
  const fake: FakeChapa = { app, payments, failWith: undefined };
  const failed = (message: string) => ({ status: "failed", message, data: null });

  app.use("/v1", express.json(), (req, res, next) => {
    if (fake.failWith) return void res.status(fake.failWith).json(failed("Something went wrong"));
    if (req.headers.authorization !== `Bearer ${secretKey}`) return void res.status(401).json(failed("Invalid API Key or User doesn't exist"));
    next();
  });

  app.post("/v1/transaction/initialize", (req, res) => {
    const body = req.body as Record<string, string | undefined>;
    if (!body.amount || !body.currency || !body.tx_ref) return void res.status(400).json(failed("validation.required"));
    if (payments.has(body.tx_ref)) return void res.status(400).json(failed("Transaction reference has been used before"));
    payments.set(body.tx_ref, {
      amount: body.amount,
      currency: body.currency,
      returnUrl: body.return_url ?? "",
      status: "pending",
      reference: randomBytes(6).toString("hex"),
    });
    res.json({ message: "Hosted Link", status: "success", data: { checkout_url: `${publicUrl}/pay/${body.tx_ref}` } });
  });

  app.get("/v1/transaction/verify/:txRef", (req, res) => {
    const payment = payments.get(req.params.txRef);
    if (!payment) return void res.status(404).json(failed("Invalid transaction or Transaction not found"));
    if (payment.status === "pending") return void res.status(404).json({ message: "Payment not paid yet", status: null, data: null });
    const { amount, currency, status, reference } = payment;
    res.json({
      message: "Payment details",
      status: "success",
      data: { amount: Number(amount), currency, status, reference, tx_ref: req.params.txRef, mode: "test", type: "API" },
    });
  });

  app.put("/v1/transaction/cancel/:txRef", (req, res) => {
    const payment = payments.get(req.params.txRef);
    if (!payment || payment.status === "success") return void res.status(400).json(failed("Only active transactions can be cancelled"));
    payment.closed = true;
    res.json({ message: "Transaction cancelled", status: "success", data: null });
  });

  app.get("/pay/:txRef", (req, res) => {
    const payment = payments.get(req.params.txRef);
    if (!payment) return void res.status(404).send("Unknown payment");
    if (payment.closed) return void res.status(410).send("This payment page is closed.");
    res.send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <title>Practice payment page</title>
      <style>body{font:18px system-ui;max-width:32rem;margin:15vh auto;padding:0 1rem}button{font:inherit;padding:.8rem 1.4rem;margin:0 .5rem .5rem 0}</style>
      <h1>Practice payment page</h1><p>This is not Chapa. No money moves.</p><p><strong>${payment.currency} ${payment.amount}</strong></p>
      <form method="post"><button name="result" value="success">Pay</button><button name="result" value="failed/cancelled">Cancel payment</button></form></html>`);
  });

  app.post("/pay/:txRef", express.urlencoded({ extended: false }), (req, res) => {
    const payment = payments.get(req.params.txRef);
    if (!payment) return void res.status(404).send("Unknown payment");
    if (payment.status === "pending" && !payment.closed) {
      payment.status = (req.body as { result?: string }).result === "success" ? "success" : "failed/cancelled";
    }
    if (webhook) void sendMessage(webhook, webhookBody(req.params.txRef, payment));
    res.redirect(303, payment.returnUrl);
  });

  return fake;
}

/** The message Chapa sends when a payment changes, in its documented shape. */
export function webhookBody(txRef: string, { amount, currency, status, reference }: FakePayment): string {
  return JSON.stringify({ event: `charge.${status}`, currency, amount, charge: "0.00", status, mode: "test", reference, type: "API", tx_ref: txRef });
}

export function signatureHeaders(body: string, secret: string): Record<string, string> {
  const sign = (text: string) => createHmac("sha256", secret).update(text).digest("hex");
  return { "chapa-signature": sign(secret), "x-chapa-signature": sign(body) };
}

async function sendMessage({ url, secret }: { url: string; secret: string }, body: string): Promise<void> {
  await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...signatureHeaders(body, secret) }, body }).catch(
    (error: Error) => console.error(`Webhook was not delivered: ${error.message}`),
  );
}

import { randomBytes } from "node:crypto";
import express, { type Express } from "express";

/**
 * A stand-in for Chapa, for tests and local use only. It follows the public documentation:
 * https://developer.chapa.co. It has never been compared with the real service.
 */
export interface FakePayment {
  amount: string;
  currency: string;
  returnUrl: string;
  status: "pending" | "success" | "failed/cancelled";
  reference: string;
}

export interface FakeChapa {
  app: Express;
  payments: Map<string, FakePayment>;
  /** Set to make the next calls fail with this HTTP status. */
  failWith: number | undefined;
}

export function createFakeChapa({ publicUrl, secretKey }: { publicUrl: string; secretKey: string }): FakeChapa {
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

  app.get("/pay/:txRef", (req, res) => {
    const payment = payments.get(req.params.txRef);
    if (!payment) return void res.status(404).send("Unknown payment");
    res.send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <title>Practice payment page</title>
      <style>body{font:18px system-ui;max-width:32rem;margin:15vh auto;padding:0 1rem}button{font:inherit;padding:.8rem 1.4rem;margin:0 .5rem .5rem 0}</style>
      <h1>Practice payment page</h1><p>This is not Chapa. No money moves.</p><p><strong>${payment.currency} ${payment.amount}</strong></p>
      <form method="post"><button name="result" value="success">Pay</button><button name="result" value="failed/cancelled">Cancel payment</button></form></html>`);
  });

  app.post("/pay/:txRef", express.urlencoded({ extended: false }), (req, res) => {
    const payment = payments.get(req.params.txRef);
    if (!payment) return void res.status(404).send("Unknown payment");
    if (payment.status === "pending") {
      payment.status = (req.body as { result?: string }).result === "success" ? "success" : "failed/cancelled";
    }
    res.redirect(303, payment.returnUrl);
  });

  return fake;
}

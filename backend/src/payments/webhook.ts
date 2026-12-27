import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import express, { Router } from "express";
import { z } from "zod";
import type { Pool } from "../db/pool.js";
import { ApiError } from "../http/errors.js";
import type { PaymentService } from "./service.js";

const message = z.object({ event: z.string().max(100), tx_ref: z.string().max(200) });

/**
 * Is this message really from Chapa? The signature covers the message itself, so a changed amount breaks it.
 *
 * Chapa also sends `chapa-signature`, which is the same for every message because it signs only the secret.
 * Whoever sees it once could reuse it for any message, so we do not accept it.
 */
export function hasValidSignature(rawBody: Buffer, signature: string | undefined, secret: string): boolean {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const given = Buffer.from(signature, "hex");
  // Chapa's sample code signs the parsed and re-written JSON. That equals the raw text unless the spacing
  // or escaping differs, so both forms are tried. Both need the secret.
  const candidates: (Buffer | string)[] = [rawBody];
  try {
    candidates.push(JSON.stringify(JSON.parse(rawBody.toString("utf8"))));
  } catch {
    return false;
  }
  // Plain === stops at the first wrong byte, and that time difference helps an attacker to guess.
  return candidates.some((text) => timingSafeEqual(createHmac("sha256", secret).update(text).digest(), given));
}

export function webhookRoutes(pool: Pool, payments: PaymentService, secret: string): Router {
  const router = Router();

  // The signature needs the exact bytes, so this route must see the body before any JSON parser.
  router.post("/", express.raw({ type: () => true, limit: "100kb" }), async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!hasValidSignature(rawBody, req.get("x-chapa-signature"), secret)) {
      throw new ApiError(401, "bad_signature", "The signature is missing or wrong.");
    }
    const body: unknown = JSON.parse(rawBody.toString("utf8"));
    const parsed = message.safeParse(body);
    // Payout messages, for example, have no tx_ref. Saying 200 stops Chapa from sending them again.
    if (!parsed.success) return void res.json({ received: true });

    const { rows } = await pool.query<{ id: number; handled: boolean }>(
      `INSERT INTO payment_messages (body_hash, tx_ref, event, body) VALUES ($1, $2, $3, $4)
       ON CONFLICT (body_hash) DO UPDATE SET body_hash = EXCLUDED.body_hash
       RETURNING id, handled_at IS NOT NULL AS handled`,
      [createHash("sha256").update(rawBody).digest(), parsed.data.tx_ref, parsed.data.event, body],
    );
    const { id, handled } = rows[0]!;
    if (!handled) {
      // The message is only a hint that something happened. What happened, we ask Chapa ourselves.
      if (!(await payments.checkReference(parsed.data.tx_ref))) {
        // Anything but 200 makes Chapa send the message again later, and this message stays unhandled.
        throw new ApiError(503, "try_again", "The payment could not be checked now.");
      }
      await pool.query("UPDATE payment_messages SET handled_at = now() WHERE id = $1", [id]);
    }
    res.json({ received: true });
  });

  return router;
}

import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/** Proof that a shopper's turn has come. */
export interface Turn {
  saleId: string;
  userId: number;
  /** The place in the queue. Each place is given out once, so it also names this one turn. */
  place: number;
  /** In milliseconds. */
  until: number;
}

/**
 * Signs turns, so the API can refuse invented ones without asking the database. The signature also covers the
 * sign-in of the shopper, which is not part of the text. So a copied admission does not work in another browser.
 * Whether a turn was already used, only the database knows: see waiting-room.ts.
 */
export class Admissions {
  private readonly key: Buffer;

  /** Makes its own key from a secret that the API already has, so there is nothing new to set up. */
  constructor(secret: string) {
    this.key = Buffer.from(hkdfSync("sha256", secret, "", "arada flash sale admission v1", 32));
  }

  issue(turn: Turn, sessionId: string): string {
    const text = Buffer.from(JSON.stringify([turn.saleId, turn.userId, turn.place, turn.until])).toString("base64url");
    return `${text}.${this.sign(text, sessionId).toString("base64url")}`;
  }

  /** Returns undefined when it was not issued by us for exactly this sale, shopper and sign-in. */
  read(admission: string, saleId: string, userId: number, sessionId: string): Turn | undefined {
    const [text = "", signature = ""] = admission.split(".");
    const given = Buffer.from(signature, "base64url");
    const expected = this.sign(text, sessionId);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;
    // Safe to read now: only we can have written it.
    const [sale, user, place, until] = JSON.parse(Buffer.from(text, "base64url").toString()) as [string, number, number, number];
    return sale === saleId && user === userId ? { saleId, userId, place, until } : undefined;
  }

  private sign(text: string, sessionId: string): Buffer {
    return createHmac("sha256", this.key).update(`${text}.${sessionId}`).digest();
  }
}

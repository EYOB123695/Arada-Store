import { createHash } from "node:crypto";
import { isIPv6 } from "node:net";
import type { Response } from "express";
import type { Db } from "../db/pool.js";
import { ApiError } from "../http/errors.js";

export interface Limit {
  key: string;
  max: number;
  seconds: number;
}

/**
 * Counts one attempt per limit and refuses when any is used up. The attempt is counted before the
 * work starts, so many parallel guesses cannot slip through together.
 */
export async function enforceLimits(db: Db, res: Response, limits: Limit[]): Promise<void> {
  for (const { key, max, seconds } of limits) {
    const { rows } = await db.query<{ hits: number; retryAfter: number }>(
      `INSERT INTO rate_limits AS r (key, hits, resets_at) VALUES ($1, 1, now() + make_interval(secs => $2))
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE WHEN r.resets_at <= now() THEN 1 ELSE r.hits + 1 END,
         resets_at = CASE WHEN r.resets_at <= now() THEN EXCLUDED.resets_at ELSE r.resets_at END
       RETURNING hits, ceil(extract(epoch FROM resets_at - now()))::int AS "retryAfter"`,
      [key, seconds],
    );
    const { hits, retryAfter } = rows[0]!;
    if (hits > max) {
      res.setHeader("Retry-After", retryAfter);
      throw new ApiError(429, "too_many_attempts", `Too many attempts. Try again in ${Math.ceil(retryAfter / 60)} minutes.`);
    }
  }
}

export async function clearLimit(db: Db, key: string): Promise<void> {
  await db.query("DELETE FROM rate_limits WHERE key = $1", [key]);
}

const digest = (text: string) => createHash("sha256").update(text).digest("base64url").slice(0, 22);

/** One home usually owns a whole /64 of IPv6 addresses, so those count as one visitor. */
export function visitorKey(ip = "unknown"): string {
  if (!isIPv6(ip) || ip.startsWith("::ffff:")) return ip.replace("::ffff:", "");
  const [head = "", tail] = ip.split("::");
  const groups = head.split(":").filter(Boolean);
  if (tail !== undefined) while (groups.length < 4) groups.push("0");
  return `${groups.slice(0, 4).join(":")}::/64`;
}

export function loginLimits(email: string, ip: string | undefined) {
  const visitor = visitorKey(ip);
  const account = digest(email.toLowerCase());
  return {
    // One visitor guessing one account.
    pair: { key: `login:${account}:${visitor}`, max: 5, seconds: 15 * 60 },
    // One visitor trying many accounts. Higher, because offices and mobile networks share addresses.
    visitor: { key: `login:visitor:${visitor}`, max: 50, seconds: 15 * 60 },
    // Many visitors guessing one account.
    account: { key: `login:account:${account}`, max: 100, seconds: 60 * 60 },
  };
}

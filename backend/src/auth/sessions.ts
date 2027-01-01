import { createHash, randomBytes } from "node:crypto";
import type { Db } from "../db/pool.js";

const ROTATE_AFTER = "15 minutes";
// Requests already on their way when the cookie changes still carry the old one.
const OLD_TOKEN_GRACE = "60 seconds";
const IDLE_LIFETIME = "7 days";
const MAX_LIFETIME = "30 days";

export interface User {
  id: number;
  email: string;
  name: string;
  role: "customer" | "admin";
}

export interface IssuedToken {
  token: string;
  expiresAt: Date;
}

const newToken = () => randomBytes(32).toString("base64url");
// The token is 256 random bits, so a fast hash is enough. Slow hashes are for guessable passwords.
const hashToken = (token: string) => createHash("sha256").update(token).digest();

export async function startSession(db: Db, userId: number): Promise<IssuedToken> {
  const token = newToken();
  const { rows } = await db.query<{ expiresAt: Date }>(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + $3::interval) RETURNING expires_at AS "expiresAt"`,
    [userId, hashToken(token), IDLE_LIFETIME],
  );
  return { token, expiresAt: rows[0]!.expiresAt };
}

/** Finds who a cookie belongs to. Never changes the cookie. */
export const findSessionUser = async (db: Db, token: string): Promise<User | undefined> => (await findSession(db, token))?.user;

/** Also gives the id of the sign-in, which stays the same when the cookie is renewed. Never send it to the browser. */
export async function findSession(db: Db, token: string): Promise<{ id: string; user: User } | undefined> {
  const tokenHash = hashToken(token);
  const { rows } = await db.query<User & { stolen: boolean; sessionId: string }>(
    `SELECT u.id, u.email, u.name, u.role, s.id AS "sessionId",
            s.token_hash <> $1 AND s.rotated_at < now() - $2::interval AS stolen
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE (s.token_hash = $1 OR s.previous_token_hash = $1) AND s.expires_at > now()`,
    [tokenHash, OLD_TOKEN_GRACE],
  );
  const row = rows[0];
  if (!row) return undefined;
  if (row.stolen) {
    // Someone holds a cookie that was replaced a while ago. We cannot tell the thief from the owner, so both must sign in.
    await db.query("DELETE FROM sessions WHERE id = $1", [row.sessionId]);
    return undefined;
  }
  return { id: row.sessionId, user: { id: row.id, email: row.email, name: row.name, role: row.role } };
}

/** Replaces the token when it is due. Of several requests at the same moment, only one gets a new token. */
export async function rotateSession(db: Db, token: string): Promise<IssuedToken | undefined> {
  const replacement = newToken();
  const { rows } = await db.query<{ expiresAt: Date }>(
    `UPDATE sessions
        SET previous_token_hash = token_hash, token_hash = $2, rotated_at = now(),
            expires_at = least(now() + $4::interval, created_at + $5::interval)
      WHERE token_hash = $1 AND rotated_at < now() - $3::interval AND expires_at > now()
      RETURNING expires_at AS "expiresAt"`,
    [hashToken(token), hashToken(replacement), ROTATE_AFTER, IDLE_LIFETIME, MAX_LIFETIME],
  );
  return rows[0] && { token: replacement, expiresAt: rows[0].expiresAt };
}

export async function endSession(db: Db, token: string): Promise<void> {
  await db.query("DELETE FROM sessions WHERE token_hash = $1 OR previous_token_hash = $1", [hashToken(token)]);
}

import { Router } from "express";
import pg from "pg";
import { z } from "zod";
import type { Pool } from "../db/pool.js";
import { ApiError } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { currentUser, requireUser, type SessionCookie } from "./middleware.js";
import { checkPassword, hashPassword, passwordProblem } from "./password.js";
import { clearLimit, enforceLimits, loginLimits, visitorKey } from "./rate-limit.js";
import { endSession, findSessionUser, rotateSession, startSession, type User } from "./sessions.js";

const email = z.email("Enter a valid email address.").max(254);
// The upper limit stops someone from sending a huge text to keep the hash function busy.
const password = z.string().min(10, "Use at least 10 characters.").max(128, "Use at most 128 characters.");

const registration = z
  .object({ name: z.string().trim().min(2, "Enter your name.").max(100), email, password })
  .superRefine((value, context) => {
    const message = passwordProblem(value.password, value.email);
    if (message) context.addIssue({ code: "custom", path: ["password"], message });
  });

const credentials = z.object({ email, password: z.string().min(1).max(128) });

export function authRoutes(pool: Pool, cookie: SessionCookie): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  router.post("/register", async (req, res) => {
    const input = validate(registration, req.body);
    await enforceLimits(pool, res, [{ key: `register:${visitorKey(req.ip)}`, max: 20, seconds: 60 * 60 }]);
    const passwordHash = await hashPassword(input.password);
    const user = await insertUser(pool, input.email, input.name, passwordHash);
    cookie.write(res, await startSession(pool, user.id));
    res.status(201).json({ user });
  });

  router.post("/login", async (req, res) => {
    const input = validate(credentials, req.body);
    const limits = loginLimits(input.email, req.ip);
    await enforceLimits(pool, res, [limits.pair, limits.visitor, limits.account]);

    const { rows } = await pool.query<User & { passwordHash: string }>(
      `SELECT id, email, name, role, password_hash AS "passwordHash" FROM users WHERE lower(email) = lower($1)`,
      [input.email],
    );
    const account = rows[0];
    const ok = await checkPassword(account?.passwordHash, input.password);
    if (!account || !ok) throw new ApiError(401, "wrong_credentials", "The email or password is not right.");

    await clearLimit(pool, limits.pair.key);
    // A sign-in always gets a new token and drops the old one, so a planted cookie is useless (session fixation).
    const oldToken = cookie.read(req);
    if (oldToken) await endSession(pool, oldToken);
    cookie.write(res, await startSession(pool, account.id));
    const { id, name, role } = account;
    res.json({ user: { id, email: account.email, name, role } });
  });

  router.post("/logout", async (req, res) => {
    const token = cookie.read(req);
    if (token) await endSession(pool, token);
    cookie.clear(res);
    res.status(204).end();
  });

  // For the browser: says who is signed in and quietly renews the cookie when it is due.
  router.get("/session", async (req, res) => {
    const token = cookie.read(req);
    const user = token && (await findSessionUser(pool, token));
    if (!token || !user) {
      if (token) cookie.clear(res);
      res.json({ user: null });
      return;
    }
    const renewed = await rotateSession(pool, token);
    if (renewed) cookie.write(res, renewed);
    res.json({ user });
  });

  // For the Next.js server, which cannot pass a new cookie on to the browser. So this never renews it.
  router.get("/me", requireUser(pool, cookie), (_req, res) => {
    res.json({ user: currentUser(res) });
  });

  return router;
}

async function insertUser(pool: Pool, address: string, name: string, passwordHash: string): Promise<User> {
  try {
    const { rows } = await pool.query<User>(
      "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name, role",
      [address, name, passwordHash],
    );
    return rows[0]!;
  } catch (error) {
    if (error instanceof pg.DatabaseError && error.constraint === "users_email_key") {
      throw new ApiError(409, "email_taken", "This email already has an account. Sign in instead.");
    }
    throw error;
  }
}

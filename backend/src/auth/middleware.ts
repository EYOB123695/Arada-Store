import { parseCookie } from "cookie";
import type { Request, RequestHandler, Response } from "express";
import type { Pool } from "../db/pool.js";
import { ApiError } from "../http/errors.js";
import { findSession, type IssuedToken, type User } from "./sessions.js";

export class SessionCookie {
  readonly name: string;

  constructor(private readonly secure: boolean) {
    // Browsers accept a __Host- cookie only with Secure, Path=/ and no Domain, so a subdomain cannot plant one.
    this.name = secure ? "__Host-arada_session" : "arada_session";
  }

  read(req: Request): string | undefined {
    return parseCookie(req.headers.cookie ?? "")[this.name] || undefined;
  }

  write(res: Response, { token, expiresAt }: IssuedToken): void {
    res.cookie(this.name, token, { ...this.options(), expires: expiresAt });
  }

  clear(res: Response): void {
    res.clearCookie(this.name, this.options());
  }

  private options() {
    return { httpOnly: true, secure: this.secure, sameSite: "lax", path: "/" } as const;
  }
}

/** Lets a request through only when it has a live session and, if given, the right role. */
export function requireUser(pool: Pool, cookie: SessionCookie, role?: User["role"]): RequestHandler {
  return async (req, res, next) => {
    const token = cookie.read(req);
    const session = token ? await findSession(pool, token) : undefined;
    if (!session) throw new ApiError(401, "not_signed_in", "Please sign in.");
    // The role is read from the database each time, so taking it away works at once.
    const { user } = session;
    if (role && user.role !== role) throw new ApiError(403, "not_allowed", "Your account cannot do this.");
    res.locals.user = user;
    res.locals.sessionId = session.id;
    next();
  };
}

/** The user that requireUser found. */
export function currentUser(res: Response): User {
  const user = res.locals.user as User | undefined;
  if (!user) throw new Error("currentUser needs requireUser on the route");
  return user;
}

/** The id of the sign-in that requireUser found. */
export function currentSessionId(res: Response): string {
  const id = res.locals.sessionId as string | undefined;
  if (!id) throw new Error("currentSessionId needs requireUser on the route");
  return id;
}

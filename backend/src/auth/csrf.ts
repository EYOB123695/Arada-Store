import type { RequestHandler } from "express";
import { ApiError } from "../http/errors.js";

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Stops other websites from acting with a shopper's cookie. Browsers attach an Origin header to every
 * POST, PUT, PATCH and DELETE, and a web page cannot fake it. SameSite=Lax on the cookie is the second lock.
 */
export function sameOriginOnly(allowedOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (safeMethods.has(req.method)) return next();
    const { origin, cookie } = req.headers;
    // No Origin and no cookie means a script or a server, which has no shopper to abuse.
    if (origin === allowedOrigin || (origin === undefined && !cookie)) return next();
    throw new ApiError(403, "wrong_origin", "This request did not come from the shop.");
  };
}

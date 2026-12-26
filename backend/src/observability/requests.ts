import { randomUUID } from "node:crypto";
import type { Request, RequestHandler } from "express";
import { log, runWithRequestId } from "./log.js";
import { requestSeconds } from "./metrics.js";

/**
 * Gives every request an id, and writes one log line and one measurement when it is done.
 * The id also goes back to the browser, so a customer's problem can be found in the logs.
 */
export const observeRequests: RequestHandler = (req, res, next) => {
  const given = req.get("x-request-id");
  // Only harmless characters. Otherwise a visitor could write whatever they like into our logs.
  const requestId = given && /^[\w-]{8,64}$/.test(given) ? given : randomUUID();
  res.set("X-Request-Id", requestId);
  const start = process.hrtime.bigint();

  runWithRequestId(requestId, () => {
    // "close" also comes when the visitor gives up before the answer is ready.
    res.on("close", () => {
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      const route = routeOf(req);
      const status = res.writableFinished ? res.statusCode : 499;
      requestSeconds.observe({ method: req.method, route, status }, seconds);
      // Load balancers ask for the health every few seconds. Those lines would bury the rest.
      if (route.startsWith("/api/health") && status === 200) return;
      const line = { method: req.method, route, status, ms: Math.round(seconds * 1000) };
      if (status >= 500) log.error(line, "request");
      else log.info(line, "request");
    });
    next();
  });
};

/** The pattern of the route that answered, such as /api/orders/:id. */
function routeOf(req: Request): string {
  const route = req.route as { path?: unknown } | undefined;
  if (typeof route?.path !== "string") return "unknown";
  // Express forgets where the router was mounted when an error is thrown, so req.baseUrl cannot be used here.
  // The pattern covers the last parts of the address, and what is in front of it never contains an id.
  const parts = (path: string) => path.split("/").filter(Boolean);
  const pattern = parts(route.path);
  const address = parts(req.originalUrl.split("?")[0]!);
  return `/${[...address.slice(0, address.length - pattern.length), ...pattern].join("/")}`;
}

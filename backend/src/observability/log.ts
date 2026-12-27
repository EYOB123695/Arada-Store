import { AsyncLocalStorage } from "node:async_hooks";
import pino from "pino";

/** Remembers which request the code is working for, without passing an id through every function. */
const context = new AsyncLocalStorage<{ requestId: string }>();

export const runWithRequestId = <T>(requestId: string, work: () => T): T => context.run({ requestId }, work);

/**
 * One line of JSON for each event, so a log service can search and count them.
 * Never log bodies, cookies, addresses or search texts: they belong to our customers.
 */
export const log = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info"),
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
  // "error" instead of 50, because people read this too.
  formatters: { level: (label) => ({ level: label }) },
  // Every line that is written during a request gets its id by itself.
  mixin: () => context.getStore() ?? {},
});

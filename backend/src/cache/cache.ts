import { createClient } from "redis";
import { log } from "../observability/log.js";
import { cacheAnswers } from "../observability/metrics.js";

/** Keeps answers that are asked for often. The shop must work, only slower, when there is no cache. */
export interface Cache {
  /** Returns the kept value, or loads and keeps it. */
  remember<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T>;
  /** Makes everything kept so far count as old. */
  forgetAll(): Promise<void>;
  status(): "up" | "down" | "off";
  close(): Promise<void>;
}

export const noCache: Cache = {
  remember: (_key, _seconds, load) => load(),
  forgetAll: () => Promise.resolve(),
  status: () => "off",
  close: () => Promise.resolve(),
};

// Redis normally answers in under a millisecond. After this long, asking PostgreSQL is the better plan.
const ANSWER_WITHIN_MS = 100;

export function createRedisCache(url: string, prefix = "arada"): Cache {
  const redis = createClient({
    url,
    // Without this, commands wait in line while Redis is away, and shoppers wait with them.
    disableOfflineQueue: true,
    socket: { connectTimeout: 2_000, reconnectStrategy: (retries) => Math.min(100 * 2 ** retries, 5_000) },
  });
  let wasUp = true;
  redis.on("error", (error: Error) => {
    if (wasUp) log.error({ err: error }, "Redis is away, answering from the database");
    wasUp = false;
  });
  redis.on("ready", () => {
    wasUp = true;
  });
  // Do not wait for it: the shop also starts without Redis. The client keeps trying by itself.
  redis.connect().catch(() => {});

  const versionKey = `${prefix}:version`;
  const loading = new Map<string, Promise<unknown>>();

  /** The answer of Redis, or undefined when it is away or slow. Never throws. */
  async function ask<T>(command: () => Promise<T>): Promise<T | undefined> {
    if (!redis.isReady) return undefined;
    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<undefined>((resolve) => {
      timer = setTimeout(resolve, ANSWER_WITHIN_MS, undefined);
    });
    try {
      return await Promise.race([command(), tooLate]);
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  async function lookUp<T>(name: string, seconds: number, load: () => Promise<T>): Promise<T> {
    // The version is part of every key. Raising it once makes all old entries unreachable, and Redis
    // removes them when their time is up. It is read before the database, so an answer that was loaded
    // just before a change is kept under the old version and never seen again.
    const version = await ask(async () => (await redis.get(versionKey)) ?? "0");
    if (version === undefined) {
      cacheAnswers.inc({ result: "away" });
      return load();
    }
    const key = `${prefix}:${version}:${name}`;
    const kept = await ask(() => redis.get(key));
    cacheAnswers.inc({ result: kept ? "hit" : "miss" });
    if (kept) return JSON.parse(kept) as T;
    const value = await load();
    await ask(() => redis.set(key, JSON.stringify(value), { expiration: { type: "EX", value: seconds } }));
    return value;
  }

  return {
    remember<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> {
      // When a popular entry runs out, a hundred visitors may ask at once. Only the first one loads it.
      const current = loading.get(key) as Promise<T> | undefined;
      if (current) return current;
      const next = lookUp(key, seconds, load).finally(() => loading.delete(key));
      loading.set(key, next);
      return next;
    },
    async forgetAll() {
      const done = await ask(() => redis.incr(versionKey));
      if (done === undefined) log.error("The cache could not be cleared. Old lists disappear when their time is up.");
    },
    status: () => (redis.isReady ? "up" : "down"),
    close: () => Promise.resolve(redis.destroy()),
  };
}

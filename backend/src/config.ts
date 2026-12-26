import { z } from "zod";

const flag = z.enum(["true", "false"]).transform((value) => value === "true");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Where Prometheus reads the numbers. Keep this port closed to the internet. */
  METRICS_PORT: z.coerce.number().int().positive().optional(),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DATABASE_POOL_SIZE: z.coerce.number().int().positive().default(10),
  /** Optional. Without it nothing is cached and the shop still works. */
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
  /** The shop's public address. Requests that change something must come from here. */
  WEB_ORIGIN: z.url({ protocol: /^https?$/ }).transform((value) => new URL(value).origin),
  /** False only for local use over plain http. */
  COOKIE_SECURE: flag.default(true),
  /**
   * How many addresses our own proxies add to the end of X-Forwarded-For. A load balancer adds one.
   * Next.js adds none: it passes on whatever the visitor sent. So in production something in front of
   * Next.js must add the real address, or visitors can invent one and dodge the per-visitor limits.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
  /** How long unpaid orders keep their stock. */
  HOLD_MINUTES: z.coerce.number().positive().default(30),
  CHAPA_BASE_URL: z.url({ protocol: /^https?$/ }).default("https://api.chapa.co/v1"),
  CHAPA_SECRET_KEY: z.string().min(16),
  /** The "secret hash" from the webhook page of the Chapa dashboard. */
  CHAPA_WEBHOOK_SECRET: z.string().min(16),
});

export type Config = z.infer<typeof schema>;

/** Reads the environment once at start-up, so a bad setting stops the process early. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

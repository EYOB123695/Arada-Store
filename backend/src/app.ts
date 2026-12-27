import express, { type Express } from "express";
import helmet from "helmet";
import { sameOriginOnly } from "./auth/csrf.js";
import { SessionCookie } from "./auth/middleware.js";
import { authRoutes } from "./auth/routes.js";
import { catalogueRoutes } from "./catalogue/routes.js";
import type { Config } from "./config.js";
import type { Pool } from "./db/pool.js";
import { healthRoutes } from "./health/routes.js";
import { errorHandler, unknownRoute } from "./http/errors.js";

export interface AppDependencies {
  pool: Pool;
  config: Pick<Config, "WEB_ORIGIN" | "COOKIE_SECURE" | "TRUST_PROXY_HOPS">;
}

/** Builds the app without opening a port, so tests can use it directly. */
export function createApp({ pool, config }: AppDependencies): Express {
  const app = express();
  const cookie = new SessionCookie(config.COOKIE_SECURE);
  // Decides which X-Forwarded-For entry is the real visitor. Too high a number would let visitors invent an address.
  app.set("trust proxy", config.TRUST_PROXY_HOPS);
  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));

  app.use("/api/health", healthRoutes(pool));
  app.use("/api", sameOriginOnly(config.WEB_ORIGIN));
  app.use("/api/auth", authRoutes(pool, cookie));
  app.use("/api", catalogueRoutes(pool));

  app.use(unknownRoute);
  app.use(errorHandler);
  return app;
}

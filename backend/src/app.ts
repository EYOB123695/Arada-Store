import express, { type Express } from "express";
import helmet from "helmet";
import { adminRoutes } from "./admin/routes.js";
import { sameOriginOnly } from "./auth/csrf.js";
import { SessionCookie } from "./auth/middleware.js";
import { authRoutes } from "./auth/routes.js";
import type { Cache } from "./cache/cache.js";
import { catalogueRoutes } from "./catalogue/routes.js";
import type { Config } from "./config.js";
import type { Pool } from "./db/pool.js";
import { healthRoutes } from "./health/routes.js";
import { errorHandler, unknownRoute } from "./http/errors.js";
import { observeRequests } from "./observability/requests.js";
import { cartRoutes, orderRoutes } from "./orders/routes.js";
import type { PaymentService } from "./payments/service.js";
import { webhookRoutes } from "./payments/webhook.js";
import { Admissions } from "./sales/admission.js";
import { adminSaleRoutes, saleRoutes } from "./sales/routes.js";
import { WaitingRoom } from "./sales/waiting-room.js";

export interface AppDependencies {
  pool: Pool;
  cache: Cache;
  payments: PaymentService;
  config: Pick<Config, "WEB_ORIGIN" | "COOKIE_SECURE" | "TRUST_PROXY_HOPS" | "HOLD_MINUTES" | "CHAPA_SECRET_KEY" | "CHAPA_WEBHOOK_SECRET">;
}

/** Builds the app without opening a port, so tests can use it directly. */
export function createApp({ pool, cache, payments, config }: AppDependencies): Express {
  const app = express();
  const cookie = new SessionCookie(config.COOKIE_SECURE);
  const admissions = new Admissions(config.CHAPA_SECRET_KEY);
  const room = new WaitingRoom(pool, admissions);
  // Decides which X-Forwarded-For entry is the real visitor. Too high a number would let visitors invent an address.
  app.set("trust proxy", config.TRUST_PROXY_HOPS);
  app.use(observeRequests);
  app.use(helmet());
  // Before the JSON parser, because the signature needs the untouched bytes. It has no cookie, so no origin check.
  app.use("/api/payments/chapa/webhook", webhookRoutes(pool, payments, config.CHAPA_WEBHOOK_SECRET));
  app.use(express.json({ limit: "100kb" }));

  app.use("/api/health", healthRoutes(pool, cache));
  app.use("/api", sameOriginOnly(config.WEB_ORIGIN));
  app.use("/api/auth", authRoutes(pool, cookie));
  app.use("/api/cart", cartRoutes(pool));
  app.use("/api/orders", orderRoutes(pool, cookie, payments, config.HOLD_MINUTES));
  app.use("/api/sales", saleRoutes({ pool, cookie, room, admissions, holdMinutes: config.HOLD_MINUTES }));
  app.use("/api/admin/sales", adminSaleRoutes(pool, cookie));
  app.use("/api/admin", adminRoutes(pool, cookie, payments, cache));
  app.use("/api", catalogueRoutes(pool, cache));

  app.use(unknownRoute);
  app.use(errorHandler);
  return app;
}

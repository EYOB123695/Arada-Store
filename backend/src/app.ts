import express, { type Express } from "express";
import helmet from "helmet";
import { catalogueRoutes } from "./catalogue/routes.js";
import type { Pool } from "./db/pool.js";
import { healthRoutes } from "./health/routes.js";
import { errorHandler, unknownRoute } from "./http/errors.js";

export interface AppDependencies {
  pool: Pool;
}

/** Builds the app without opening a port, so tests can use it directly. */
export function createApp({ pool }: AppDependencies): Express {
  const app = express();
  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));

  app.use("/api/health", healthRoutes(pool));
  app.use("/api", catalogueRoutes(pool));

  app.use(unknownRoute);
  app.use(errorHandler);
  return app;
}

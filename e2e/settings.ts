/** Addresses and keys of the servers that the browser tests start. */
export const WEB_PORT = 3100;
export const API_PORT = 4100;
export const PAYMENTS_PORT = 4300;

export const apiEnv = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://arada:arada@localhost:5432/arada_e2e",
  PORT: String(API_PORT),
  WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
  COOKIE_SECURE: "false",
  // A Redis that is not running is fine too: then the API answers from the database.
  REDIS_URL: process.env.E2E_REDIS_URL ?? "redis://localhost:6379/1",
  CHAPA_BASE_URL: `http://localhost:${PAYMENTS_PORT}/v1`,
  CHAPA_SECRET_KEY: "CHASECK_TEST-local-fake",
  CHAPA_WEBHOOK_SECRET: "local-webhook-secret",
};

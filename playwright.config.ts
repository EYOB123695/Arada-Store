import { defineConfig, devices } from "@playwright/test";

const WEB_PORT = 3100;
const API_PORT = 4100;
const PAYMENTS_PORT = 4300;
const databaseUrl = process.env.E2E_DATABASE_URL ?? "postgres://arada:arada@localhost:5432/arada_e2e";

// Needs PostgreSQL, and a build of both apps: `npm run build` here and in backend/.
export default defineConfig({
  testDir: "e2e",
  // More workers than this slow each other down, because every page is rendered by one Next.js server.
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: `http://localhost:${WEB_PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: "node test/reset-e2e-database.mjs && node dist/cli/migrate.js && node dist/cli/seed.js && node dist/server.js",
      cwd: "backend",
      url: `http://localhost:${API_PORT}/api/health`,
      env: { DATABASE_URL: databaseUrl, PORT: String(API_PORT), WEB_ORIGIN: `http://localhost:${WEB_PORT}`, COOKIE_SECURE: "false", CHAPA_BASE_URL: `http://localhost:${PAYMENTS_PORT}/v1`, CHAPA_SECRET_KEY: "CHASECK_TEST-local-fake", CHAPA_WEBHOOK_SECRET: "local-webhook-secret" },
    },
    {
      command: "node dist/dev/fake-chapa-server.js",
      cwd: "backend",
      port: PAYMENTS_PORT,
      env: { FAKE_CHAPA_WEBHOOK_URL: `http://localhost:${API_PORT}/api/payments/chapa/webhook`, FAKE_CHAPA_PORT: String(PAYMENTS_PORT), CHAPA_SECRET_KEY: "CHASECK_TEST-local-fake" },
    },
    {
      command: `npx next start -p ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_URL: `http://localhost:${API_PORT}` },
    },
  ],
});

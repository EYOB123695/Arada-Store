import { defineConfig, devices } from "@playwright/test";
import { API_PORT, apiEnv, PAYMENTS_PORT, WEB_PORT } from "./e2e/settings";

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
      env: apiEnv,
    },
    {
      command: "node dist/dev/fake-chapa-server.js",
      cwd: "backend",
      port: PAYMENTS_PORT,
      env: {
        FAKE_CHAPA_PORT: String(PAYMENTS_PORT),
        FAKE_CHAPA_WEBHOOK_URL: `http://localhost:${API_PORT}/api/payments/chapa/webhook`,
        CHAPA_SECRET_KEY: apiEnv.CHAPA_SECRET_KEY,
        CHAPA_WEBHOOK_SECRET: apiEnv.CHAPA_WEBHOOK_SECRET,
      },
    },
    {
      command: `npx next start -p ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_URL: `http://localhost:${API_PORT}` },
    },
  ],
});

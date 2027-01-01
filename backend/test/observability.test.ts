import { Writable } from "node:stream";
import pino from "pino";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startJobs } from "../src/jobs/scheduler.js";
import { log, runWithRequestId } from "../src/observability/log.js";
import { registry, watchDatabase } from "../src/observability/metrics.js";
import { createShopper, createTestApp, createTestPool, resetDatabase, testConfig } from "./helpers.js";

const pool = createTestPool();
const api = request(createTestApp(pool).app);
const lines: Record<string, unknown>[] = [];

beforeAll(async () => {
  await resetDatabase(pool);
  watchDatabase(pool);
  // Reads what the real logger writes.
  const symbols = pino.symbols;
  Object.assign(log, {
    [symbols.streamSym]: new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
        done();
      },
    }),
  });
  log.level = "info";
});
beforeEach(() => lines.splice(0));
afterAll(() => pool.end());

describe("request ids and logs", () => {
  it("keeps a given id and returns it", async () => {
    const { headers } = await api.get("/api/categories").set("X-Request-Id", "abc-12345678");
    expect(headers["x-request-id"]).toBe("abc-12345678");
    expect(lines).toEqual([
      expect.objectContaining({ level: "info", requestId: "abc-12345678", method: "GET", route: "/api/categories", status: 200, msg: "request" }),
    ]);
  });

  it("replaces an id that could spoil the logs", async () => {
    for (const bad of ["short", "x".repeat(65), 'a","level":"fatal"']) {
      const { headers } = await api.get("/api/categories").set("X-Request-Id", bad);
      expect(headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    }
  });

  it("does not mix up the ids of requests at the same moment", async () => {
    const seen = await Promise.all(
      ["one", "two", "three"].map((id) =>
        runWithRequestId(id, async () => {
          await pool.query("SELECT pg_sleep(0.02)");
          log.info("hello");
          return id;
        }),
      ),
    );
    expect(lines.map(({ requestId }) => requestId).sort()).toEqual(seen.sort());
  });

  it("writes the pattern of the address and no personal data", async () => {
    const { cookie } = await createShopper(pool);
    await api.get(`/api/orders/${crypto.randomUUID()}`).set("Cookie", cookie).expect(404);
    await api.get("/api/products?search=private-words");
    await api.post("/api/auth/login").set("Origin", testConfig.WEB_ORIGIN).send({ email: "someone@example.com", password: "private-password" });
    expect(lines.map(({ route }) => route)).toEqual(["/api/orders/:id", "/api/products", "/api/auth/login"]);
    expect(JSON.stringify(lines)).not.toMatch(/private|someone|arada_session/);
  });

  it("stays quiet about good health checks", async () => {
    await api.get("/api/health").expect(200);
    expect(lines).toEqual([]);
  });
});

describe("metrics", () => {
  it("counts requests by route, and orders from the database", async () => {
    await api.get("/api/products/plain-white-mug").expect(200);
    await api.get("/api/no/such/thing").expect(404);
    const text = await registry.metrics();
    expect(text).toMatch(/http_request_duration_seconds_count\{method="GET",route="\/api\/products\/:slug",status="200"\} 1/);
    expect(text).toContain('route="unknown",status="404"');
    expect(text).toContain("shop_refunds_due 0");
    expect(text).toContain("shop_events_dead 0");
    expect(text).toContain("shop_events_late_seconds 0");
    expect(text).toContain('database_connections{state="waiting"} 0');
  });

  it("counts jobs that fail, and logs why", async () => {
    let rounds = 0;
    const jobs = startJobs([{ name: "broken", everyMs: 1, run: () => (rounds++ ? Promise.resolve() : Promise.reject(new Error("no luck"))) }]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    await jobs.stop();
    expect(lines).toContainEqual(expect.objectContaining({ level: "error", job: "broken", msg: "job failed", err: expect.objectContaining({ message: "no luck" }) }));
    expect(await registry.metrics()).toContain('job_duration_seconds_count{task="broken",result="failed"} 1');
  });
});

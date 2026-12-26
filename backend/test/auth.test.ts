import express from "express";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { requireUser, SessionCookie } from "../src/auth/middleware.js";
import { visitorKey } from "../src/auth/rate-limit.js";
import { errorHandler } from "../src/http/errors.js";
import { createTestPool, resetDatabase, testConfig } from "./helpers.js";

const pool = createTestPool();
const api = request(createApp({ pool, config: testConfig }));
const origin = testConfig.WEB_ORIGIN;
const selam = { name: "Selam", email: "selam@example.com", password: "three blue buses" };

const post = (path: string, cookie?: string) => {
  const call = api.post(path).set("Origin", origin);
  return cookie ? call.set("Cookie", cookie) : call;
};
const cookieOf = (response: request.Response) => (response.get("Set-Cookie") ?? [])[0]?.split(";")[0] ?? "";
const register = async () => cookieOf(await post("/api/auth/register").send(selam).expect(201));
const me = (cookie: string) => api.get("/api/auth/me").set("Cookie", cookie);

beforeEach(() => resetDatabase(pool));
afterAll(() => pool.end());

describe("accounts", () => {
  it("registers, signs out and signs in again", async () => {
    const cookie = await register();
    expect((await me(cookie).expect(200)).body.user).toMatchObject({ email: selam.email, role: "customer" });
    await post("/api/auth/logout", cookie).expect(204);
    await me(cookie).expect(401);
    const again = await post("/api/auth/login").send({ email: "SELAM@example.com", password: selam.password }).expect(200);
    await me(cookieOf(again)).expect(200);
    expect(JSON.stringify(again.body)).not.toContain("argon2");
  });

  it("sets a cookie that scripts and plain http cannot read", async () => {
    const response = await post("/api/auth/register").send(selam);
    const header = response.get("Set-Cookie")?.[0] ?? "";
    expect(header).toMatch(/^__Host-arada_session=/);
    for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) expect(header).toContain(part);
    expect(header).not.toContain("Domain");
  });

  it("stores neither the password nor the cookie", async () => {
    const token = (await register()).split("=")[1]!;
    const { rows: users } = await pool.query("SELECT password_hash FROM users");
    expect(users[0].password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    const { rows: sessions } = await pool.query("SELECT encode(token_hash, 'escape') AS stored FROM sessions");
    expect(sessions[0].stored).not.toContain(token);
  });

  it("refuses a second account for the same email in other letters", async () => {
    await register();
    const { body } = await post("/api/auth/register").send({ ...selam, email: "Selam@Example.com" }).expect(409);
    expect(body.error.code).toBe("email_taken");
  });

  it.each([
    ["short", "tooshort"],
    ["common", "Password123"],
    ["equal to the email", selam.email],
  ])("refuses a password that is %s", async (_why, password) => {
    const { body } = await post("/api/auth/register").send({ ...selam, password }).expect(400);
    expect(body.error.details[0].field).toBe("password");
  });

  it("nobody can make themselves an admin while registering", async () => {
    const { body } = await post("/api/auth/register").send({ ...selam, role: "admin" }).expect(201);
    expect(body.user.role).toBe("customer");
  });

  it("answers the same for a wrong password and an unknown email", async () => {
    await register();
    const wrong = await post("/api/auth/login").send({ email: selam.email, password: "not the password" }).expect(401);
    const unknown = await post("/api/auth/login").send({ email: "who@example.com", password: "not the password" }).expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });
});

describe("sessions", () => {
  const age = (minutes: number) =>
    pool.query("UPDATE sessions SET rotated_at = now() - make_interval(mins => $1)", [minutes]);

  it("renews an old cookie once, and accepts the old one only for a moment", async () => {
    const first = await register();
    expect(cookieOf(await api.get("/api/auth/session").set("Cookie", first))).toBe("");

    await age(20);
    const answers = await Promise.all([1, 2, 3].map(() => api.get("/api/auth/session").set("Cookie", first)));
    const renewed = answers.map(cookieOf).filter(Boolean);
    expect(renewed).toHaveLength(1);
    for (const { body } of answers) expect(body.user.email).toBe(selam.email);

    const second = renewed[0]!;
    await me(first).expect(200);
    await me(second).expect(200);
  });

  it("ends the session when a replaced cookie is used later", async () => {
    const stolen = await register();
    await age(20);
    const fresh = cookieOf(await api.get("/api/auth/session").set("Cookie", stolen));
    await age(2);
    await me(stolen).expect(401);
    await me(fresh).expect(401);
  });

  it("gives a new token at sign-in and drops the one sent along", async () => {
    const before = await register();
    const after = cookieOf(await post("/api/auth/login", before).send(selam).expect(200));
    expect(after).not.toBe(before);
    await me(before).expect(401);
    await me(after).expect(200);
  });

  it("refuses expired and made-up cookies", async () => {
    const cookie = await register();
    await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second'");
    await me(cookie).expect(401);
    await me("__Host-arada_session=made-up").expect(401);
  });
});

describe("cross-site requests", () => {
  it("refuses other origins, and cookies without an origin", async () => {
    const cookie = await register();
    const evil = await api.post("/api/auth/logout").set("Cookie", cookie).set("Origin", "https://evil.test").expect(403);
    expect(evil.body.error.code).toBe("wrong_origin");
    await api.post("/api/auth/logout").set("Cookie", cookie).set("Origin", "null").expect(403);
    await api.post("/api/auth/logout").set("Cookie", cookie).expect(403);
    await api.post("/api/auth/login").set("Origin", "https://evil.test").send(selam).expect(403);
    await me(cookie).expect(200);
  });
});

describe("login limits", () => {
  const guess = (ip: string, password = "wrong password") =>
    post("/api/auth/login").set("X-Forwarded-For", ip).send({ email: selam.email, password });

  it("stops after 5 wrong tries, also when they arrive together, and even for the right password", async () => {
    await register();
    const answers = await Promise.all(Array.from({ length: 12 }, () => guess("198.51.100.7")));
    const statuses = answers.map(({ status }) => status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(7);

    const blocked = await guess("198.51.100.7", selam.password).expect(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    // The owner, at another address, is not locked out by the attacker.
    await guess("203.0.113.9", selam.password).expect(200);
  });

  it("cannot be dodged by adding a made-up address", async () => {
    await register();
    for (let index = 0; index < 5; index++) await guess(`10.0.0.${index}, 198.51.100.7`).expect(401);
    await guess("10.0.0.99, 198.51.100.7").expect(429);
  });

  it("opens again when the time is over", async () => {
    await register();
    for (let index = 0; index < 6; index++) await guess("198.51.100.7");
    await pool.query("UPDATE rate_limits SET resets_at = now() - interval '1 second'");
    await guess("198.51.100.7", selam.password).expect(200);
  });

  it("treats one IPv6 network as one visitor", () => {
    expect(visitorKey("2001:db8:1:2:aaaa::1")).toBe(visitorKey("2001:db8:1:2:bbbb::9"));
    expect(visitorKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(visitorKey("::ffff:192.0.2.1")).toBe("192.0.2.1");
  });
});

describe("roles", () => {
  it("lets only admins in, and reacts at once when the role changes", async () => {
    const app = express();
    app.get("/admin", requireUser(pool, new SessionCookie(true), "admin"), (_req, res) => void res.json({ ok: true }));
    app.use(errorHandler);
    const cookie = await register();
    const visit = () => request(app).get("/admin").set("Cookie", cookie);
    await request(app).get("/admin").expect(401);
    await visit().expect(403);
    await pool.query("UPDATE users SET role = 'admin'");
    await visit().expect(200);
    await pool.query("UPDATE users SET role = 'customer'");
    await visit().expect(403);
  });
});

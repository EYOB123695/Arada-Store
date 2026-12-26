import { expect, test } from "@playwright/test";

const newEmail = () => `shopper-${crypto.randomUUID()}@example.com`;

test("register, stay signed in, sign out, sign in", async ({ page, context }) => {
  const email = newEmail();
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile/);
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Name").fill("Selam");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAccessibleDescription(/first that attackers try/);

  await page.getByLabel("Password", { exact: true }).fill("three blue buses");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Selam" })).toBeVisible();

  const [cookie] = await context.cookies();
  expect(cookie).toMatchObject({ name: "arada_session", httpOnly: true, sameSite: "Lax" });
  expect(await page.evaluate(() => document.cookie)).toBe("");

  await page.reload();
  await expect(page.getByText(email)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeAttached();
  await page.goto("/profile");
  await expect(page).toHaveURL(/login/);

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("wrong wrong wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "not right" })).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill("three blue buses");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Selam" })).toBeVisible();
});

test("sign-in cannot send people to another site", async ({ page }) => {
  for (const next of ["https://evil.test", "//evil.test", "/\\evil.test", "/\t/evil.test"]) {
    await page.goto(`/register?next=${encodeURIComponent(next)}`);
    const link = page.getByRole("link", { name: "Sign in", exact: true }).last();
    expect(await link.getAttribute("href")).not.toContain("evil");
  }
});

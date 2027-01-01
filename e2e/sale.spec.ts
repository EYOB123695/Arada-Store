import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { fillAddress, signUp } from "./helpers";
import { apiEnv } from "./settings";

const expectNoAxeProblems = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
const newPage = async (browser: Browser, baseURL: string) => (await browser.newContext({ baseURL })).newPage();

async function openAdmin(browser: Browser, baseURL: string): Promise<Page> {
  const page = await newPage(browser, baseURL);
  const email = await signUp(page, baseURL);
  execFileSync("node", ["dist/cli/set-role.js", email, "admin"], { cwd: "backend", env: { ...process.env, ...apiEnv } });
  return page;
}

test("a flash sale: queue, turn, pay, and the next person waits for the piece", async ({ page, browser, baseURL }, { project }) => {
  test.setTimeout(90_000);
  // Both projects run at the same time, and a product can have only one sale at a time.
  const name = project.name === "phone" ? "Woven floor rug" : "Reading lamp";

  const team = await openAdmin(browser, baseURL!);
  await team.goto("/admin/sales");
  await team.getByLabel("Product", { exact: true }).selectOption({ label: await team.getByRole("option", { name: new RegExp(`^${name}`) }).innerText() });
  await team.getByLabel("Price in birr").fill("99.50");
  await team.getByLabel("Pieces").fill("1");
  await expectNoAxeProblems(team);
  await team.getByRole("button", { name: "Create sale" }).click();
  const row = team.getByRole("listitem").filter({ has: team.getByRole("heading", { name, exact: true }) });
  await expect(row).toContainText("On now");
  const address = (await row.getByRole("link", { name }).getAttribute("href"))!;

  // A visitor is asked to sign in and comes back.
  await page.goto(address);
  await expectNoAxeProblems(page);
  await expect(page.getByRole("link", { name: "Sign in", exact: true }).last()).toHaveAttribute("href", `/login?next=${address}`);
  await signUp(page, baseURL!);
  await page.reload();
  await page.getByRole("button", { name: "Join the queue" }).click();

  await expect(page.getByRole("heading", { name: "It is your turn" })).toBeVisible();
  await expectNoAxeProblems(page);

  // The only piece is kept for the first shopper, so the second one waits.
  const second = await newPage(browser, baseURL!);
  await signUp(second, baseURL!);
  await second.goto(address);
  await second.getByRole("button", { name: "Join the queue" }).click();
  await expect(second.getByRole("heading", { name: "You are next" })).toBeVisible();
  await expectNoAxeProblems(second);
  await second.reload();
  await expect(second.getByRole("heading", { name: "You are next" })).toBeVisible();

  await fillAddress(page);
  await page.getByRole("button", { name: "Pay ETB 99.50" }).dblclick();
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Payment received" })).toBeVisible();
  await expect(page.getByText("is paid: ETB 99.50")).toBeVisible();

  await expect(second.getByRole("heading", { name: "Sold out" })).toBeVisible({ timeout: 30_000 });
  await page.goto(address);
  await expect(page.getByRole("heading", { name: "You ordered in this sale" })).toBeVisible();

  await team.reload();
  await expect(row).toContainText("1 of 1 paid");
  await row.getByRole("button", { name: `End now: sale of ${name}` }).click();
  await row.getByRole("button", { name: "Yes, end it" }).click();
  await expect(row).toContainText("Over");
  await expectNoAxeProblems(team);
});

test("before the start there is a countdown and no way to join", async ({ page, browser, baseURL }, { project }) => {
  const name = project.name === "phone" ? "White mesh cap" : "Gold-tone wrist watch";
  const team = await openAdmin(browser, baseURL!);
  const { items } = (await (await team.request.get("/api/products?limit=100")).json()) as { items: { id: number; name: string }[] };
  const id = crypto.randomUUID();
  const created = await team.request.post("/api/admin/sales", {
    headers: { Origin: baseURL! },
    data: {
      id, productId: items.find((item) => item.name === name)!.id, priceMinor: 100, quantity: 1, perCustomer: 1, minutes: 5,
      startsAt: new Date(Date.now() + 20_000).toISOString(),
    },
  });
  expect(created.status()).toBe(201);

  await signUp(page, baseURL!);
  await page.goto(`/sales/${id}`);
  await expect(page.getByRole("heading", { name: "The sale has not started yet" })).toBeVisible();
  await expect(page.getByRole("timer")).toContainText(/^00:[01]\d$/);
  await expect(page.getByRole("button", { name: "Join the queue" })).toHaveCount(0);
  await expectNoAxeProblems(page);
  // The page changes by itself when it starts.
  await page.getByRole("button", { name: "Join the queue" }).click({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "It is your turn" })).toBeVisible();
});

test("a sale that does not exist gives a 404 page", async ({ page }) => {
  expect((await page.goto(`/sales/${crypto.randomUUID()}`))!.status()).toBe(404);
});

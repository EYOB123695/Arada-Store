import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addToCart, fillAddress, signUp } from "./helpers";
import { apiEnv } from "./settings";

function makeAdmin(email: string): void {
  execFileSync("node", ["dist/cli/set-role.js", email, "admin"], { cwd: "backend", env: { ...process.env, ...apiEnv } });
}

async function buyMug(page: Page): Promise<string> {
  await addToCart(page, "plain-white-mug");
  await page.goto("/checkout");
  await fillAddress(page);
  await page.getByRole("button", { name: /^Pay ETB/ }).click();
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await page.getByRole("link", { name: "Follow your order" }).click();
  await expect(page.getByRole("heading", { name: /^Order \d+$/ })).toBeVisible();
  return page.url().split("/").at(-1)!;
}
const expectNoAxeProblems = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
const currentStep = (page: Page) => page.getByRole("list", { name: "Progress" }).locator('[aria-current="step"]');

test("the team moves an order along and the customer sees it", async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  await signUp(page, baseURL!);
  const id = await buyMug(page);
  await expect(currentStep(page)).toContainText("Paid");
  await expectNoAxeProblems(page);

  const team = await (await browser.newContext({ baseURL: baseURL! })).newPage();
  makeAdmin(await signUp(team, baseURL!));
  await team.goto("/admin/orders");
  await expect(team.getByRole("table")).toBeVisible();
  await expectNoAxeProblems(team);
  await team.locator(`a[href="/admin/orders/${id}"]`).click();
  await team.getByLabel("Note for the team").fill("Wrap it twice");
  await team.getByRole("button", { name: "Mark as packed" }).click();
  await expect(team.getByText("Wrap it twice")).toBeVisible();
  await expectNoAxeProblems(team);
  await team.getByRole("button", { name: "Mark as sent" }).click();
  await expect(team.getByRole("button", { name: "Mark as delivered" })).toBeEnabled();

  await page.reload();
  await expect(currentStep(page)).toContainText("On its way");
  await expect(page.getByText("Wrap it twice")).toBeHidden();
  await team.getByRole("button", { name: "Mark as delivered" }).click();
  await expect(team.getByRole("button", { name: /^Mark as (packed|sent|delivered)/ })).toHaveCount(0);

  await page.goto("/orders");
  await expect(page.getByRole("listitem").filter({ hasText: "Delivered" })).toBeVisible();
  await expectNoAxeProblems(page);
});

test("a receipt that could not be written is started again by the team", async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  await signUp(page, baseURL!);
  const id = await buyMug(page);
  const number = /\d+/.exec(await page.getByRole("heading", { level: 1 }).innerText())![0];
  // A worker writes the receipt a few seconds after the payment.
  const receipt = page.getByText(/^Receipt \d+$/);
  await expect(async () => {
    await page.reload();
    await expect(receipt).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 20_000 });

  // The state after the last failed try: no receipt, and a delivery that nobody takes any more.
  const sql = `WITH gone AS (DELETE FROM receipts WHERE order_id = $1)
    UPDATE event_deliveries SET state = 'dead', attempts = 8, last_error = 'The printer is on fire'
     WHERE consumer = 'receipts' AND event_id IN (SELECT id FROM order_events WHERE order_id = $1)`;
  const script = `const c = new (require("pg").Client)(process.env.DATABASE_URL); c.connect().then(() => c.query(process.argv[1], [process.argv[2]])).then(() => c.end())`;
  execFileSync("node", ["-e", script, sql, id], { cwd: "backend", env: { ...process.env, ...apiEnv } });
  await page.reload();
  await expect(receipt).toHaveCount(0);

  const team = await (await browser.newContext({ baseURL: baseURL! })).newPage();
  makeAdmin(await signUp(team, baseURL!));
  await team.goto("/admin/events");
  const row = team.getByRole("listitem").filter({ has: team.getByRole("link", { name: `order ${number}`, exact: true }) });
  await expect(row).toContainText("The printer is on fire");
  await expectNoAxeProblems(team);
  await row.getByRole("button", { name: `Try again: Receipt for order ${number}` }).click();
  await expect(row).toHaveCount(0);

  await expect(async () => {
    await team.goto(`/admin/orders/${id}`);
    await expect(team.getByText(/^Receipt \d+$/)).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 20_000 });
  await expect(team.getByText("Waits to be packed")).toBeVisible();
  await expectNoAxeProblems(team);
});

test("the team adds stock and removes no more than it has", async ({ page, baseURL }, { project }) => {
  makeAdmin(await signUp(page, baseURL!));
  await page.goto("/admin/stock");
  // Both projects run at the same time, so each counts its own product.
  const name = project.name === "phone" ? "Braided bracelet" : "Stone pendant necklace";
  const row = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const before = Number(/(\d+) to sell/.exec(await row.innerText())![1]);
  await expectNoAxeProblems(page);

  const change = async (pieces: string) => {
    await page.getByRole("button", { name: `Change stock of ${name}` }).click();
    await row.getByLabel("Pieces to add").fill(pieces);
    await row.getByRole("button", { name: "Save" }).click();
  };
  await change("4");
  await expect(row).toContainText(`${before + 4} to sell`);
  await expect(page.getByText(`+4 ${name}, now`)).toBeVisible();
  await change("-9999");
  await expect(row.getByRole("alert")).toContainText("You can remove at most");
  await expectNoAxeProblems(page);
});

test("customers and visitors cannot open the team pages", async ({ page, baseURL }) => {
  await page.goto("/admin/stock");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Fstock/);
  await signUp(page, baseURL!);
  for (const path of ["/admin/orders", "/admin/stock", "/admin/events", `/admin/orders/${crypto.randomUUID()}`]) {
    const response = await page.goto(path);
    expect(response!.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Nothing at this address" })).toBeVisible();
  }
});

import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { addToCart, fillAddress, signUp } from "./helpers";

test("visitors sign in first and keep their cart", async ({ page }) => {
  await addToCart(page, "plain-white-mug");
  await page.goto("/checkout");
  await expect(page).toHaveURL(/\/login\?next=%2Fcheckout/);
});

test("buy: address, pay, see the paid order, cart is empty", async ({ page, baseURL }) => {
  await signUp(page, baseURL!);
  await addToCart(page, "plain-white-mug");
  await page.goto("/checkout");
  await page.getByRole("button", { name: "Pay ETB 320" }).click();
  await expect(page.getByLabel("Phone number")).toBeFocused();
  await expect(page.getByLabel("Phone number")).toHaveAccessibleDescription(/10 digits/);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await fillAddress(page);
  await page.getByRole("button", { name: "Pay ETB 320" }).dblclick();
  await expect(page.getByText("ETB 320.00")).toBeVisible();
  await page.getByRole("button", { name: "Pay", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Payment received" })).toBeVisible();
  await expect(page.getByText("Piassa, near the cinema")).toBeVisible();
  await page.goto("/cart");
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
});

test("going back and paying again reuses the same order", async ({ page, baseURL }) => {
  await signUp(page, baseURL!);
  await addToCart(page, "plain-white-mug");
  const orderIds = new Set<string>();
  page.on("request", (request) => {
    const id = /\/api\/orders\/([^/]+)\/payment$/.exec(request.url())?.[1];
    if (id) orderIds.add(id);
  });
  const paymentPages = new Set<string>();
  for (let round = 0; round < 2; round++) {
    await page.goto("/checkout");
    await fillAddress(page);
    await page.getByRole("button", { name: /^Pay ETB/ }).click();
    await expect(page.getByRole("heading", { name: "Practice payment page" })).toBeVisible();
    paymentPages.add(page.url());
  }
  expect(orderIds.size).toBe(1);
  expect(paymentPages.size).toBe(1);
});

test("an unpaid order never looks paid", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await signUp(page, baseURL!);
  await addToCart(page, "plain-white-mug");
  await page.goto("/checkout");
  await fillAddress(page);
  await page.getByRole("button", { name: /^Pay ETB/ }).click();
  await page.getByRole("button", { name: "Cancel payment" }).click();
  await expect(page.getByRole("heading", { name: "Checking your payment" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Not paid yet" })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("heading", { name: "Payment received" })).toBeHidden();
  await page.goto("/cart");
  await expect(page.getByRole("heading", { name: "Your cart", exact: true })).toBeVisible();
});

test("someone else's order does not exist for you", async ({ page, baseURL }) => {
  await signUp(page, baseURL!);
  await page.goto(`/checkout/success?order=${crypto.randomUUID()}`);
  await expect(page.getByRole("heading", { name: "Nothing at this address" })).toBeVisible();
});

test("a price in the browser cannot be changed by hand", async ({ page, baseURL }) => {
  await signUp(page, baseURL!);
  await addToCart(page, "mustard-armchair");
  await page.evaluate(() => {
    const cart = localStorage.getItem("arada-cart-v3")!;
    localStorage.setItem("arada-cart-v3", cart.replace(/"priceMinor":\d+/, '"priceMinor":100'));
  });
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: "Pay ETB 18,900" })).toBeEnabled();
});

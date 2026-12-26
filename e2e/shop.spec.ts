import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("filter, open a product, add it and change the cart", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Categories" }).getByRole("link", { name: /^Leather/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Leather" })).toBeVisible();
  await page.getByRole("link", { name: "Folded card wallet" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Folded card wallet" })).toBeVisible();
  await page.getByRole("button", { name: "One more Folded card wallet" }).click();
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Folded card wallet added to cart" })).toBeAttached();

  await page.getByRole("link", { name: /^Cart/ }).first().click();
  const total = page.getByRole("complementary", { name: "Total" });
  await expect(total).toContainText("ETB 2,900");
  await page.getByRole("button", { name: "One more Folded card wallet" }).click();
  await expect(total).toContainText("ETB 4,350");

  await page.reload();
  await expect(total).toContainText("ETB 4,350");
  await page.getByRole("button", { name: "Remove Folded card wallet" }).click();
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
});

test("search finds products and explains an empty result", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("searchbox", { name: "Search products" }).fill("honey");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 3, name: /Raw forest honey/ })).toBeVisible();

  await page.getByRole("searchbox", { name: "Search products" }).fill("qqqq");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/search=qqqq/);
  await expect(page.getByText("Nothing here matches “qqqq”.")).toBeVisible();
  await page.getByRole("link", { name: "Show everything" }).click();
  await expect(page.getByRole("heading", { name: "Everything in the shop" })).toBeVisible();
});

test("unknown product gives a 404 page", async ({ page }) => {
  const response = await page.goto("/products/no-such-thing");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Nothing at this address" })).toBeVisible();
});

test("the keyboard can skip to the content and buy", async ({ page, isMobile }) => {
  test.skip(isMobile, "phones have no Tab key");
  await page.goto("/products/plain-white-mug");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
  const add = page.getByRole("button", { name: "Add to cart", exact: true });
  for (let presses = 0; presses < 8 && !(await add.evaluate((node) => node === document.activeElement)); presses++) {
    await page.keyboard.press("Tab");
  }
  await expect(add).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: /^Cart/ }).first()).toContainText("1");
});

test("checkout names each wrong field", async ({ page }) => {
  await page.goto("/products/plain-white-mug");
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await page.goto("/checkout");
  await page.getByLabel("Phone number").fill("123");
  await page.getByRole("button", { name: /^Pay/ }).click();
  await expect(page.getByLabel("Phone number")).toHaveAccessibleDescription(/10 digits/);
  await expect(page.getByLabel("First name")).toBeFocused();
});

test("the payment page never claims success without proof", async ({ page }) => {
  await page.goto("/checkout/success?tx_ref=made-up");
  await expect(page.getByRole("heading", { name: "We could not confirm a payment" })).toBeVisible();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`pages pass the accessibility scan in ${colorScheme} mode and fit the screen`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    for (const path of ["/", "/products/mustard-armchair", "/cart", "/login", "/register", "/nowhere"]) {
      await page.goto(path);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${path} ${id} ${nodes[0]?.html}`)).toEqual([]);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
    }
  });
}

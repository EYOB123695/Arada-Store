import { expect, type Page } from "@playwright/test";

/** Creates an account through the API. The browser context keeps the session cookie. */
export async function signUp(page: Page, baseURL: string): Promise<string> {
  const email = `shopper-${crypto.randomUUID()}@example.com`;
  const response = await page.request.post("/api/auth/register", {
    headers: { Origin: baseURL },
    data: { name: "Selam Bekele", email, password: "three blue buses" },
  });
  expect(response.status()).toBe(201);
  return email;
}

export async function addToCart(page: Page, slug: string): Promise<void> {
  await page.goto(`/products/${slug}`);
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
}

export async function fillAddress(page: Page): Promise<void> {
  await page.getByLabel("Phone number").fill("0911234567");
  await page.getByLabel("Sub-city").selectOption("Arada");
  await page.getByLabel("Address").fill("Piassa, near the cinema");
}

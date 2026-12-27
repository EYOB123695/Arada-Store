import { ApiProblem, callApi } from "@/lib/browser-api";
import type { Order } from "@/lib/types";

export interface CheckoutRequest {
  items: { productId: number; quantity: number }[];
  contact: { name: string; phone: string; subCity: string; addressLine: string };
  expectedTotalMinor: number;
}

const STORAGE_KEY = "arada-checkout-attempt";

/**
 * One key for one purchase. The same cart and address give the same key again, even after a reload,
 * so a retry finds the first order. A changed cart or address is a new purchase and gets a new key.
 */
function keyFor(request: string): string {
  const saved = sessionStorage.getItem(STORAGE_KEY);
  if (saved) {
    const attempt = JSON.parse(saved) as { key: string; request: string };
    if (attempt.request === request) return attempt.key;
  }
  const key = crypto.randomUUID();
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ key, request }));
  return key;
}

/** Returns false when there was nothing to forget, for example when an old order is opened again. */
export function forgetCheckoutAttempt(): boolean {
  const existed = sessionStorage.getItem(STORAGE_KEY) !== null;
  sessionStorage.removeItem(STORAGE_KEY);
  return existed;
}

export function placeOrder(request: CheckoutRequest): Promise<Order> {
  return callApi<Order>("POST", "/orders", request, { "Idempotency-Key": keyFor(JSON.stringify(request)) });
}

/** Returns the address of the payment page. */
export async function openPayment(orderId: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      return (await callApi<{ checkoutUrl: string }>("POST", `/orders/${orderId}/payment`)).checkoutUrl;
    } catch (error) {
      // Another click is opening the page right now. It will be ready in a moment.
      if (!(error instanceof ApiProblem) || error.code !== "payment_starting" || attempt === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
}

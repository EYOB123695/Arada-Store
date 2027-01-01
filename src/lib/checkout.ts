import { ApiProblem, callApi } from "@/lib/browser-api";
import type { Order } from "@/lib/types";

export interface CheckoutRequest {
  items: { productId: number; quantity: number }[];
  contact: { name: string; phone: string; subCity: string; addressLine: string };
  expectedTotalMinor: number;
}

const STORAGE_KEY = "arada-checkout-attempt";
/** Separate, because buying in a sale has nothing to do with the cart. */
const SALE_STORAGE_KEY = "arada-sale-attempt";

/**
 * One key for one purchase. The same cart and address give the same key again, even after a reload,
 * so a retry finds the first order. A changed cart or address is a new purchase and gets a new key.
 */
function keyFor(request: string, storageKey = STORAGE_KEY): string {
  const saved = sessionStorage.getItem(storageKey);
  if (saved) {
    const attempt = JSON.parse(saved) as { key: string; request: string };
    if (attempt.request === request) return attempt.key;
  }
  const key = crypto.randomUUID();
  sessionStorage.setItem(storageKey, JSON.stringify({ key, request }));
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

export interface SaleOrderRequest extends Omit<CheckoutRequest, "items"> {
  quantity: number;
  /** Proof from the server that it is this shopper's turn. */
  admission: string;
}

export function placeSaleOrder(saleId: string, request: SaleOrderRequest): Promise<Order> {
  return callApi<Order>("POST", `/sales/${saleId}/orders`, request, { "Idempotency-Key": keyFor(JSON.stringify(request), SALE_STORAGE_KEY) });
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

import { z } from "zod";

/** Chapa works in birr with decimals. We work in whole santim. These two functions are the only bridge. */
export const toBirr = (minor: number): string => `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;

export function fromBirr(amount: string | number): number | undefined {
  // Read the digits as text. Multiplying by 100 would turn 1.15 into 114.99999999999999.
  const match = /^(\d{1,12})(?:\.(\d{1,2})0*)?$/.exec(String(amount));
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : undefined;
}

export interface PaymentRequest {
  txRef: string;
  amountMinor: number;
  email: string;
  name: string;
  phone: string;
  returnUrl: string;
}

export type PaymentReport =
  | { state: "success"; txRef: string; amountMinor: number | undefined; currency: string; reference: string | null }
  | { state: "failed" }
  | { state: "refunded" }
  /** Not paid yet, or an answer we do not understand. Either way we must not act on it. */
  | { state: "pending" };

/** Chapa could not be reached, or refused the call. */
export class ChapaError extends Error {}

const initialized = z.object({ status: z.literal("success"), data: z.object({ checkout_url: z.url({ protocol: /^https?$/ }) }) });

const verified = z.object({
  data: z.object({
    status: z.string(),
    tx_ref: z.string(),
    amount: z.union([z.string(), z.number()]),
    currency: z.string(),
    reference: z.string().nullish(),
  }),
});

export class ChapaClient {
  constructor(private readonly options: { baseUrl: string; secretKey: string; timeoutMs?: number }) {}

  async createPayment(request: PaymentRequest): Promise<{ checkoutUrl: string }> {
    const [firstName = request.name, ...rest] = request.name.split(/\s+/);
    const { status, body } = await this.call("/transaction/initialize", {
      amount: toBirr(request.amountMinor),
      currency: "ETB",
      email: request.email,
      first_name: firstName,
      last_name: rest.join(" ") || firstName,
      phone_number: request.phone,
      tx_ref: request.txRef,
      return_url: request.returnUrl,
      customization: { title: "Arada Store" },
    });
    const answer = initialized.safeParse(body);
    if (!answer.success) throw new ChapaError(`Chapa did not open a payment page (HTTP ${status})`);
    return { checkoutUrl: answer.data.data.checkout_url };
  }

  /** What Chapa says about a payment. This, and never the browser, decides whether money arrived. */
  async verify(txRef: string): Promise<PaymentReport> {
    const { status, body } = await this.call(`/transaction/verify/${encodeURIComponent(txRef)}`);
    // Chapa answers 404 both for "Payment not paid yet" and for an unknown reference.
    if (status === 404) return { state: "pending" };
    if (status !== 200) throw new ChapaError(`Chapa could not verify a payment (HTTP ${status})`);
    const answer = verified.safeParse(body);
    if (!answer.success) return { state: "pending" };
    const { data } = answer.data;
    if (data.status === "success") {
      return {
        state: "success",
        txRef: data.tx_ref,
        amountMinor: fromBirr(data.amount),
        currency: data.currency,
        reference: data.reference ?? null,
      };
    }
    if (data.status === "refunded" || data.status === "reversed") return { state: "refunded" };
    return { state: /^(failed|cancelled|failed\/cancelled)$/.test(data.status) ? "failed" : "pending" };
  }

  /** Closes a payment page for good. Chapa allows this only while nothing was paid. */
  async cancel(txRef: string): Promise<void> {
    const { status } = await this.call(`/transaction/cancel/${encodeURIComponent(txRef)}`, undefined, "PUT");
    if (status !== 200) throw new ChapaError(`Chapa did not close a payment page (HTTP ${status})`);
  }

  private async call(path: string, payload?: unknown, method = payload ? "POST" : "GET"): Promise<{ status: number; body: unknown }> {
    try {
      const response = await fetch(this.options.baseUrl + path, {
        method,
        headers: { Authorization: `Bearer ${this.options.secretKey}`, "Content-Type": "application/json" },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    } catch (error) {
      throw new ChapaError("Chapa did not answer", { cause: error });
    }
  }
}

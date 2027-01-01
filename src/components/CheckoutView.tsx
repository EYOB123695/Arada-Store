"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import AddressForm, { type Address } from "@/components/AddressForm";
import { CartSkeleton, EmptyCart } from "@/components/CartView";
import QuoteProblem from "@/components/QuoteProblem";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ApiProblem } from "@/lib/browser-api";
import { openPayment, placeOrder } from "@/lib/checkout";
import { formatMoney } from "@/lib/money";
import type { Quote, User } from "@/lib/types";
import { useQuote } from "@/lib/useQuote";
import { useCartItems } from "@/store/useCartStore";

export default function CheckoutView({ user }: { user: User }) {
  const items = useCartItems();
  const { quote, isCurrent, error: quoteError, reload } = useQuote(items);
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  if (items === null) return <CartSkeleton />;
  if (items.length === 0) return <EmptyCart />;
  if (!quote) {
    if (!quoteError) return <CartSkeleton />;
    return (
      <div className="shell space-y-5 pt-10 md:pt-14">
        <h1 className="display text-4xl md:text-5xl">Checkout</h1>
        <Notice className="max-w-xl">{quoteError}</Notice>
        <Button onClick={reload}>Try again</Button>
      </div>
    );
  }
  const hasProblem = quote.items.some(({ problem }) => problem);

  async function pay(contact: Address) {
    setError(null);
    try {
      const order = await placeOrder({
        items: quote!.items.map(({ productId, quantity }) => ({ productId, quantity })),
        contact,
        expectedTotalMinor: quote!.totalMinor,
      });
      if (order.status !== "pending_payment") {
        // This very order was already dealt with, for example in another tab. Show it instead of charging twice.
        router.push(`/checkout/success?order=${order.id}`);
        return;
      }
      window.location.assign(await openPayment(order.id));
      // Stay in the "opening" state until the browser leaves the page.
      await new Promise(() => {});
    } catch (problem) {
      if (problem instanceof ApiProblem && problem.status === 401) {
        router.push("/login?next=/checkout");
        return;
      }
      if (problem instanceof ApiProblem && ["price_changed", "items_unavailable"].includes(problem.code)) reload();
      setError(problem instanceof ApiProblem ? problem.message : "The payment page did not open. You have not been charged. Try again.");
    }
  }

  return (
    <div className="shell pt-10 md:pt-14">
      <h1 className="display text-4xl md:text-5xl">Checkout</h1>
      <div className="mt-8 grid gap-12 lg:grid-cols-[1fr_26rem] lg:gap-20">
        <AddressForm name={user.name} total={quote.totalMinor} error={error} disabled={hasProblem || !isCurrent} onPay={pay} />
        <OrderSummary quote={quote} />
      </div>
    </div>
  );
}

function OrderSummary({ quote }: { quote: Quote }) {
  return (
    <section aria-labelledby="summary-title" className="h-fit rounded-md bg-surface p-5 sm:p-6 max-lg:order-first">
      <div className="flex items-baseline justify-between">
        <h2 id="summary-title" className="text-lg font-semibold">
          Your order
        </h2>
        <Link href="/cart" className="rounded-sm py-2 underline underline-offset-4">
          Change
        </Link>
      </div>
      <ul className="mt-3 space-y-4">
        {quote.items.map((item) => (
          <li key={item.productId} className="flex items-center gap-4">
            <div className="relative size-16 shrink-0 overflow-hidden rounded-sm bg-muted">
              {item.imageUrl && <Image src={item.imageUrl} alt="" fill sizes="64px" className="object-cover" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="leading-snug">{item.name || "A product we no longer sell"}</p>
              <p className="text-sm text-muted-foreground tabular-nums">Quantity {item.quantity}</p>
              <QuoteProblem item={item} />
            </div>
            <p className="tabular-nums">{formatMoney(item.unitPriceMinor * item.quantity)}</p>
          </li>
        ))}
      </ul>
      <p className="mt-5 flex items-baseline justify-between border-t pt-4 text-lg font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{formatMoney(quote.totalMinor)}</span>
      </p>
    </section>
  );
}

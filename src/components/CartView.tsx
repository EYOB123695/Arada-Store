"use client";

import Image from "next/image";
import Link from "next/link";
import MessagePage from "@/components/MessagePage";
import QuantityStepper from "@/components/QuantityStepper";
import QuoteProblem from "@/components/QuoteProblem";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { useQuote } from "@/lib/useQuote";
import { cartTotal, MAX_PER_ITEM, useCartItems, useCartStore, type CartItem } from "@/store/useCartStore";

export default function CartView() {
  const items = useCartItems();
  const { quote, isCurrent } = useQuote(items);
  const { removeItem, updateQuantity } = useCartStore.getState();

  if (items === null) return <CartSkeleton />;
  if (items.length === 0) return <EmptyCart />;

  // Show today's price as soon as the server answers. Until then, the price from when it was added.
  const quoted = new Map(quote?.items.map((item) => [String(item.productId), item]));
  const priceOf = (item: CartItem) => quoted.get(item.id)?.unitPriceMinor || item.priceMinor;
  const total = isCurrent ? quote!.totalMinor : cartTotal(items.map((item) => ({ ...item, priceMinor: priceOf(item) })));

  return (
    <div className="shell pt-10 md:pt-14">
      <h1 className="display text-4xl md:text-5xl">Your cart</h1>
      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_22rem] lg:gap-16">
        <ul className="divide-y border-y">
          {items.map((item) => (
            <li key={item.id} className="grid grid-cols-[6rem_1fr] gap-4 py-5 sm:grid-cols-[9rem_1fr] sm:gap-6">
              <Link href={`/products/${item.slug}`} className="relative aspect-[4/5] overflow-hidden rounded-sm bg-muted">
                <Image src={item.image} alt="" fill sizes="144px" className="object-cover" />
              </Link>
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap justify-between gap-x-6 gap-y-1">
                  <h2 className="text-lg font-semibold leading-snug">
                    <Link href={`/products/${item.slug}`} className="underline-offset-4 hover:underline">
                      {item.name}
                    </Link>
                  </h2>
                  <p className="text-lg font-semibold tabular-nums">{formatMoney(priceOf(item) * item.quantity)}</p>
                </div>
                {item.quantity > 1 && <p className="text-muted-foreground tabular-nums">{formatMoney(priceOf(item))} each</p>}
                <QuoteProblem item={quoted.get(item.id)} />
                <div className="mt-auto flex flex-wrap items-center gap-3">
                  <QuantityStepper
                    value={item.quantity}
                    max={MAX_PER_ITEM}
                    label={item.name}
                    onChange={(quantity) => updateQuantity(item.id, quantity)}
                  />
                  <Button variant="ghost" onClick={() => removeItem(item.id)} aria-label={`Remove ${item.name}`}>
                    Remove
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <aside aria-label="Total" className="h-fit space-y-5 lg:sticky lg:top-28">
          <p className="flex items-baseline justify-between gap-4">
            <span className="text-lg">Total</span>
            <span className="display text-3xl tabular-nums">{formatMoney(total)}</span>
          </p>
          <Button asChild size="lg" className="w-full">
            <Link href="/checkout">Go to checkout</Link>
          </Button>
          <Button asChild variant="ghost" className="w-full">
            <Link href="/#products">Keep shopping</Link>
          </Button>
        </aside>
      </div>
    </div>
  );
}

export function EmptyCart() {
  return (
    <MessagePage
      title="Your cart is empty"
      actions={
        <Button asChild>
          <Link href="/#products">Show everything</Link>
        </Button>
      }
    >
      <p>Things you add stay here on this device until you pay for them or take them out.</p>
    </MessagePage>
  );
}

export function CartSkeleton() {
  return (
    <div role="status" className="shell pt-10 md:pt-14">
      <span className="sr-only">Loading your cart</span>
      <div aria-hidden="true" className="space-y-6">
        <div className="skeleton h-12 w-64" />
        <div className="skeleton h-40" />
        <div className="skeleton h-40" />
      </div>
    </div>
  );
}

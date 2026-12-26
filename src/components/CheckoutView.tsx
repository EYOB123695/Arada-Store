"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { CartSkeleton, EmptyCart } from "@/components/CartView";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { formatMoney } from "@/lib/money";
import { cartTotal, useCartItems, type CartItem } from "@/store/useCartStore";

const schema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name."),
  lastName: z.string().trim().min(1, "Enter your last name."),
  email: z.email("Enter an email address such as name@example.com."),
  phoneNumber: z.string().trim().regex(/^0[79]\d{8}$/, "Enter 10 digits that start with 09 or 07."),
});

type CheckoutValues = z.infer<typeof schema>;

export default function CheckoutView() {
  const items = useCartItems();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<CheckoutValues>({ resolver: zodResolver(schema) });
  const { errors, isSubmitting } = formState;

  if (items === null) return <CartSkeleton />;
  if (items.length === 0) return <EmptyCart />;
  const total = cartTotal(items);

  async function pay(values: CheckoutValues) {
    setError(null);
    try {
      const response = await fetch("/api/chapa/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, amount: total / 100, currency: "ETB" }), // Chapa expects birr
      });
      const data = (await response.json()) as { checkout_url?: string };
      if (!response.ok || !data.checkout_url) throw new Error("Payment did not start");
      window.location.assign(data.checkout_url);
      // Stay in the "opening" state until the browser leaves the page.
      await new Promise(() => {});
    } catch {
      setError("The payment page did not open. You have not been charged. Try again in a minute.");
    }
  }

  return (
    <div className="shell pt-10 md:pt-14">
      <h1 className="display text-4xl md:text-5xl">Checkout</h1>
      <div className="mt-8 grid gap-12 lg:grid-cols-[1fr_26rem] lg:gap-20">
        <form noValidate onSubmit={handleSubmit(pay)} className="max-w-xl space-y-6">
          {error && <Notice>{error}</Notice>}
          <div className="grid gap-6 sm:grid-cols-2">
            <Field label="First name" autoComplete="given-name" error={errors.firstName?.message} {...register("firstName")} />
            <Field label="Last name" autoComplete="family-name" error={errors.lastName?.message} {...register("lastName")} />
          </div>
          <Field
            label="Email"
            type="email"
            autoComplete="email"
            hint="Only for this order."
            error={errors.email?.message}
            {...register("email")}
          />
          <Field
            label="Phone number"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="0911234567"
            error={errors.phoneNumber?.message}
            {...register("phoneNumber")}
          />
          <div className="space-y-3 pt-2">
            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Opening Chapa…" : `Pay ${formatMoney(total)}`}
            </Button>
            <p className="text-muted-foreground">You pay on Chapa’s page with Telebirr, CBE Birr or a card, then come back here.</p>
          </div>
        </form>
        <OrderSummary items={items} total={total} />
      </div>
    </div>
  );
}

function OrderSummary({ items, total }: { items: CartItem[]; total: number }) {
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
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-4">
            <div className="relative size-16 shrink-0 overflow-hidden rounded-sm bg-muted">
              <Image src={item.image} alt="" fill sizes="64px" className="object-cover" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="leading-snug">{item.name}</p>
              <p className="text-sm text-muted-foreground tabular-nums">Quantity {item.quantity}</p>
            </div>
            <p className="tabular-nums">{formatMoney(item.priceMinor * item.quantity)}</p>
          </li>
        ))}
      </ul>
      <p className="mt-5 flex items-baseline justify-between border-t pt-4 text-lg font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{formatMoney(total)}</span>
      </p>
    </section>
  );
}

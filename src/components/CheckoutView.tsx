"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { CartSkeleton, EmptyCart } from "@/components/CartView";
import QuoteProblem from "@/components/QuoteProblem";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { ApiProblem } from "@/lib/browser-api";
import { openPayment, placeOrder } from "@/lib/checkout";
import { formatMoney } from "@/lib/money";
import type { Quote, User } from "@/lib/types";
import { useQuote } from "@/lib/useQuote";
import { useCartItems } from "@/store/useCartStore";

const SUB_CITIES = [
  "Addis Ketema", "Akaky Kaliti", "Arada", "Bole", "Gullele", "Kirkos",
  "Kolfe Keranio", "Lemi Kura", "Lideta", "Nifas Silk-Lafto", "Yeka",
];

const schema = z.object({
  name: z.string().trim().min(2, "Enter the name of the person who receives the order."),
  phone: z.string().trim().regex(/^0[79]\d{8}$/, "Enter 10 digits that start with 09 or 07."),
  subCity: z.string().min(1, "Choose a sub-city."),
  addressLine: z.string().trim().min(5, "Enter a street, building or landmark.").max(200, "Use at most 200 characters."),
});

type CheckoutValues = z.infer<typeof schema>;

export default function CheckoutView({ user }: { user: User }) {
  const items = useCartItems();
  const { quote, isCurrent, error: quoteError, reload } = useQuote(items);
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<CheckoutValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: user.name, phone: "", subCity: "", addressLine: "" },
  });
  const { errors, isSubmitting } = formState;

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

  async function pay(contact: CheckoutValues) {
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
        <form noValidate onSubmit={handleSubmit(pay)} className="max-w-xl space-y-6">
          <h2 className="text-xl font-semibold">Where should it go?</h2>
          <Field label="Name" autoComplete="name" error={errors.name?.message} {...register("name")} />
          <Field
            label="Phone number"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="0911234567"
            error={errors.phone?.message}
            {...register("phone")}
          />
          <SelectField label="Sub-city" error={errors.subCity?.message} {...register("subCity")}>
            <option value="">Choose one</option>
            {SUB_CITIES.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </SelectField>
          <Field
            label="Address"
            autoComplete="street-address"
            hint="Street, building, or a landmark the driver will know."
            error={errors.addressLine?.message}
            {...register("addressLine")}
          />
          <div className="space-y-3 pt-2">
            {error && <Notice>{error}</Notice>}
            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting || hasProblem || !isCurrent}>
              {isSubmitting ? "Opening the payment page…" : `Pay ${formatMoney(quote.totalMinor)}`}
            </Button>
            <p className="text-muted-foreground">You pay on Chapa’s page with Telebirr, CBE Birr or a card, then come back here.</p>
          </div>
        </form>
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

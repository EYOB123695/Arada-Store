import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import AddToCart from "@/components/AddToCart";
import ProductGrid from "@/components/ProductGrid";
import { saleTime } from "@/components/sales/SaleStrip";
import StockNote from "@/components/StockNote";
import { getBoughtTogether, getOpenSales, getProduct, getProducts } from "@/lib/catalogue";
import { formatMoney } from "@/lib/money";
import type { Product } from "@/lib/types";

export async function generateMetadata({ params }: PageProps<"/products/[slug]">): Promise<Metadata> {
  const product = await getProduct((await params).slug);
  return product ? { title: product.name, description: product.description } : { title: "Not found" };
}

export default async function ProductPage({ params }: PageProps<"/products/[slug]">) {
  const product = await getProduct((await params).slug);
  // There is no loading.tsx here on purpose: it would send "200 OK" before we know whether the product exists.
  if (!product) notFound();
  const sale = (await getOpenSales()).find((open) => open.product.id === product.id);

  return (
    <>
      <article className="md:grid md:grid-cols-[3fr_2fr]">
        <div className="relative aspect-square bg-muted md:aspect-auto md:min-h-[calc(100dvh-4.5rem)]">
          <Image src={product.imageUrl} alt={product.imageAlt} fill preload sizes="(min-width: 768px) 60vw, 100vw" className="object-cover" />
        </div>
        <div className="px-[clamp(1rem,4vw,3rem)] py-8 md:py-16">
          <div className="max-w-md space-y-6 md:sticky md:top-28">
            <Link href={`/?category=${product.category.slug}#products`} className="inline-block py-2 font-semibold underline underline-offset-4">
              {product.category.name}
            </Link>
            <h1 className="display text-4xl lg:text-5xl">{product.name}</h1>
            <p className="text-2xl font-semibold tabular-nums">{formatMoney(product.priceMinor)}</p>
            <p className="text-lg leading-relaxed">{product.description}</p>
            {sale && (
              <p className="rounded-md bg-sign px-4 py-3 text-sign-foreground">
                <Link href={`/sales/${sale.id}`} className="font-semibold underline underline-offset-4 focus-visible:outline-sign-foreground">
                  Flash sale: {formatMoney(sale.priceMinor)}
                </Link>{" "}
                {saleTime(sale)}
              </p>
            )}
            <StockNote available={product.available} />
            <AddToCart product={product} />
            <BuyingFacts />
          </div>
        </div>
      </article>
      <Suspense fallback={null}>
        <Suggestions product={product} />
      </Suspense>
    </>
  );
}

/** The three things people ask before they buy. */
function BuyingFacts() {
  const facts = [
    { title: "Delivery", text: "To every sub-city of Addis Ababa. You give the address at checkout." },
    { title: "Payment", text: "Telebirr, CBE Birr or card, on Chapa’s page. We hold your items while you pay." },
    { title: "After you pay", text: "Follow your order from packed to delivered in your account." },
  ];
  return (
    <dl className="divide-y border-y">
      {facts.map(({ title, text }) => (
        <div key={title} className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[7.5rem_1fr]">
          <dt className="font-semibold">{title}</dt>
          <dd className="text-muted-foreground">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

async function Suggestions({ product }: { product: Product }) {
  const [together, { items }] = await Promise.all([getBoughtTogether(product.slug), getProducts({ category: product.category.slug, limit: 5 })]);
  // A new product has no orders yet. Then its shelf is the best guess.
  const related = together.length > 0 ? together : items.filter(({ id }) => id !== product.id).slice(0, 4);
  if (related.length === 0) return null;
  return (
    <section className="shell pt-16">
      <h2 className="display mb-8 text-2xl md:text-3xl">{together.length > 0 ? "Often bought together" : "On the same shelf"}</h2>
      <ProductGrid products={related} />
    </section>
  );
}

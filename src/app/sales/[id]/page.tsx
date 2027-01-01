import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import SaleRoom from "@/components/sales/SaleRoom";
import { saleEnd } from "@/components/sales/SaleStrip";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/orders";
import { apiGetOrNotFound, getUser } from "@/lib/session";
import type { Sale } from "@/lib/types";

export const metadata: Metadata = { title: "Flash sale" };

export default async function SalePage({ params }: PageProps<"/sales/[id]">) {
  const { id } = await params;
  const [sale, user] = await Promise.all([apiGetOrNotFound<Sale & { serverTime: string }>(`/sales/${encodeURIComponent(id)}`), getUser()]);
  const { product } = sale;

  return (
    <article className="md:grid md:grid-cols-[2fr_3fr]">
      <div className="relative aspect-[4/3] bg-muted md:aspect-auto md:min-h-[calc(100dvh-4.5rem)]">
        <Image src={product.imageUrl} alt={product.imageAlt} fill preload sizes="(min-width: 768px) 40vw, 100vw" className="object-cover" />
      </div>
      <div className="px-[clamp(1rem,4vw,3rem)] py-8 md:py-16">
        <div className="max-w-xl space-y-6">
          <p className="w-fit rounded-sm bg-sign px-3 py-1 font-semibold text-sign-foreground">Flash sale</p>
          <h1 className="display text-4xl lg:text-5xl">{product.name}</h1>
          <p className="flex flex-wrap items-baseline gap-x-4 text-2xl font-semibold tabular-nums">
            {formatMoney(sale.priceMinor)}
            <span className="text-lg font-normal text-muted-foreground">
              <span className="sr-only">Normal price: </span>
              <s>{formatMoney(product.priceMinor)}</s>
            </span>
          </p>
          <p className="text-muted-foreground">
            {sale.quantity} pieces, at most {sale.perCustomer} for each customer. From {formatDateTime(sale.startsAt)} to {saleEnd(sale)}, Addis Ababa time.
          </p>
          <SaleRoom initialSale={sale} serverTime={sale.serverTime} user={user} />
          <Link href={`/products/${product.slug}`} className="inline-block rounded-sm py-2 underline underline-offset-4">
            About this product
          </Link>
        </div>
      </div>
    </article>
  );
}

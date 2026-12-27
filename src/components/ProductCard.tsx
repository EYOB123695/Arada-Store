import Image from "next/image";
import Link from "next/link";
import AddToCart from "@/components/AddToCart";
import StockNote from "@/components/StockNote";
import { formatMoney } from "@/lib/money";
import type { Product } from "@/lib/types";

/** A small shop window: the price stands in the corner like a tag, the same way as in the windows on the home page. */
export default function ProductCard({ product, headingLevel: Heading = "h3" }: { product: Product; headingLevel?: "h2" | "h3" }) {
  return (
    <article className="relative">
      <Link href={`/products/${product.slug}`} className="group block rounded-sm">
        <div className="relative aspect-[4/5] overflow-hidden rounded-sm bg-muted">
          <Image
            src={product.imageUrl}
            alt=""
            fill
            sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
            className="object-cover"
          />
          <span className="absolute bottom-0 left-0 flex h-11 items-center bg-surface px-3 font-semibold tabular-nums">
            {formatMoney(product.priceMinor)}
          </span>
        </div>
        <Heading className="mt-3 font-semibold leading-snug underline-offset-4 group-hover:underline">{product.name}</Heading>
      </Link>
      <StockNote available={product.available} className="mt-0.5 text-sm" />
      {/* Same shape as the photo, so the button sits in its corner without being inside the link. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex aspect-[4/5] items-end justify-end">
        <AddToCart product={product} compact />
      </div>
    </article>
  );
}

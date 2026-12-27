import Image from "next/image";
import Link from "next/link";
import AddToCart from "@/components/AddToCart";
import StockNote from "@/components/StockNote";
import { formatMoney } from "@/lib/money";
import type { Product } from "@/lib/types";

export default function ProductCard({ product, headingLevel: Heading = "h3" }: { product: Product; headingLevel?: "h2" | "h3" }) {
  return (
    <article className="flex h-full flex-col">
      <Link href={`/products/${product.slug}`} className="group block rounded-sm">
        <div className="relative aspect-[4/5] overflow-hidden rounded-sm bg-muted">
          <Image
            src={product.imageUrl}
            alt=""
            fill
            sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
            className="object-cover"
          />
        </div>
        <Heading className="mt-3 font-semibold leading-snug underline-offset-4 group-hover:underline">{product.name}</Heading>
      </Link>
      <p className="mt-0.5 tabular-nums">{formatMoney(product.priceMinor)}</p>
      <StockNote available={product.available} className="text-sm" />
      <div className="mt-auto pt-3">
        <AddToCart product={product} compact />
      </div>
    </article>
  );
}

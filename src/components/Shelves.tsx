import Image from "next/image";
import Link from "next/link";
import type { Category } from "@/lib/types";

/** The product whose photo stands for its shelf. A new category works without one, only plainer. */
const PHOTOS: Record<string, string> = {
  "coffee-and-table": "whole-bean-coffee-500g",
  leather: "teal-top-handle-bag",
  home: "bottle-vases",
  clothing: "biker-jacket",
  jewellery: "stone-pendant-necklace",
  everyday: "field-backpack",
};

/** The home page way into the shop: one photo for each category. */
export default function Shelves({ categories }: { categories: Category[] }) {
  return (
    <nav aria-label="Categories" className="shell pt-12 md:pt-16">
      <h2 className="display text-3xl md:text-4xl">Pick a shelf</h2>
      <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:mt-8 md:gap-x-6 lg:grid-cols-6 lg:gap-x-4">
        {categories.map(({ slug, name, productCount }) => (
          <li key={slug}>
            <Link href={`/?category=${slug}#products`} className="group block rounded-sm">
              <span className="relative block aspect-square overflow-hidden rounded-sm bg-muted">
                {PHOTOS[slug] && (
                  <Image
                    src={`/products/${PHOTOS[slug]}.webp`}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) 16vw, (min-width: 640px) 33vw, 50vw"
                    className="object-cover"
                  />
                )}
              </span>
              <span className="mt-3 flex items-baseline justify-between gap-2 border-t-4 border-sign pt-2 font-semibold leading-snug">
                <span className="underline-offset-4 group-hover:underline">{name}</span>
                <span className="text-sm font-normal text-muted-foreground tabular-nums">{productCount}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

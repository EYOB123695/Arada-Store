import Link from "next/link";
import { buildShopUrl, SORTS, sortsFor, type ShopParams } from "@/lib/shop-url";
import { cn } from "@/lib/utils";

export default function SortLinks({ params }: { params: ShopParams }) {
  return (
    <nav aria-label="Sort products" className="-mx-3 flex max-w-[calc(100%+1.5rem)] overflow-x-auto px-px py-1">
      {sortsFor(params.search).map((sort) => (
        <Link
          key={sort}
          href={buildShopUrl({ ...params, sort, page: 1 })}
          aria-current={params.sort === sort ? "true" : undefined}
          className={cn(
            "inline-flex h-11 shrink-0 items-center rounded-md px-3 text-muted-foreground hover:bg-muted",
            params.sort === sort && "font-semibold text-foreground underline underline-offset-8",
          )}
        >
          {SORTS[sort]}
        </Link>
      ))}
    </nav>
  );
}

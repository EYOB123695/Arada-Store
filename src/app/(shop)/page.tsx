import Link from "next/link";
import { Suspense } from "react";
import CategoryNav from "@/components/CategoryNav";
import ProductGrid, { ProductGridSkeleton } from "@/components/ProductGrid";
import SaleStrip from "@/components/sales/SaleStrip";
import Shelves from "@/components/Shelves";
import Shopfront from "@/components/Shopfront";
import SortLinks from "@/components/SortLinks";
import { Button } from "@/components/ui/button";
import { getCategories, getOpenSales, getProduct, getProducts } from "@/lib/catalogue";
import { buildShopUrl, parseShopParams, type ShopParams } from "@/lib/shop-url";
import type { Product } from "@/lib/types";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 12;
const WINDOW_DISPLAY = ["buckled-leather-satchel", "raw-forest-honey", "bare-clay-vases"];

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const params = parseShopParams(await searchParams);
  const isFrontPage = !params.search && !params.category && params.page === 1;
  const [categories, windowDisplay, sales] = await Promise.all([
    getCategories(),
    isFrontPage ? getWindowDisplay() : [],
    isFrontPage ? getOpenSales() : [],
  ]);
  const category = categories.find(({ slug }) => slug === params.category);
  const title = params.search ? `Results for “${params.search}”` : (category?.name ?? "Everything in the shop");
  const Title = isFrontPage ? "h2" : "h1";

  return (
    <>
      {isFrontPage && (
        <>
          <Shopfront products={windowDisplay} />
          <SaleStrip sales={sales} />
          <Shelves categories={categories} />
        </>
      )}
      <section id="products" className="shell pt-12 md:pt-16">
        <div className={cn("flex flex-wrap items-end justify-between gap-x-8 gap-y-4", isFrontPage && "mb-6 md:mb-8")}>
          <Title className="display text-3xl md:text-4xl">{title}</Title>
          <SortLinks params={params} />
        </div>
        {/* On the front page the shelves above do this job. */}
        {!isFrontPage && (
          <div className="mt-5 mb-8 border-b">
            <CategoryNav categories={categories} selected={params.search ? "none" : params.category} />
          </div>
        )}
        {/* The key makes the placeholder show again for every new filter, not only on the first visit. */}
        <Suspense key={JSON.stringify(params)} fallback={<ProductGridSkeleton count={PAGE_SIZE} />}>
          <Results params={params} />
        </Suspense>
      </section>
    </>
  );
}

async function getWindowDisplay(): Promise<Product[]> {
  const products = await Promise.all(WINDOW_DISPLAY.map(getProduct));
  return products.filter((product) => product !== null);
}

async function Results({ params }: { params: ShopParams }) {
  const { items, total, similar } = await getProducts({
    search: params.search,
    category: params.category,
    sort: params.sort,
    limit: PAGE_SIZE,
    offset: (params.page - 1) * PAGE_SIZE,
  });
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (items.length === 0) {
    return (
      <div className="max-w-lg space-y-4 py-10">
        <p className="text-xl font-semibold">
          {params.search ? `Nothing here matches “${params.search}”.` : "There is nothing on this shelf."}
        </p>
        <p className="text-muted-foreground">Try a shorter word such as “bag” or “cup”, or look through the whole shop.</p>
        <Button asChild>
          <Link href="/#products">Show everything</Link>
        </Button>
      </div>
    );
  }

  return (
    <>
      {similar && (
        <p className="mb-8 max-w-prose text-lg">
          Nothing matches “{params.search}” exactly. These names are spelled almost the same.
        </p>
      )}
      <ProductGrid products={items} />
      {lastPage > 1 && (
        <nav aria-label="Pages" className="mt-14 grid grid-cols-[7rem_1fr_7rem] items-center gap-4 border-t pt-6">
          <PageLink params={params} page={params.page - 1} lastPage={lastPage} label="Previous" />
          <p className="text-center text-muted-foreground tabular-nums">
            Page {params.page} of {lastPage}
          </p>
          <PageLink params={params} page={params.page + 1} lastPage={lastPage} label="Next" />
        </nav>
      )}
    </>
  );
}

function PageLink({ params, page, lastPage, label }: { params: ShopParams; page: number; lastPage: number; label: string }) {
  if (page < 1 || page > lastPage) return <span />;
  return (
    <Button asChild variant="outline">
      <Link href={buildShopUrl({ ...params, page })}>{label}</Link>
    </Button>
  );
}

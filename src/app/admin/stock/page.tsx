import type { Metadata } from "next";
import Image from "next/image";
import AdminNav from "@/components/admin/AdminNav";
import StockEditor from "@/components/admin/StockEditor";
import { formatDateTime } from "@/lib/orders";
import { apiGetAsUser, requireAdmin } from "@/lib/session";
import { STOCK_REASONS } from "@/lib/stock";
import type { StockPage } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Stock" };

const LOW = 3;

export default async function AdminStockPage() {
  await requireAdmin("/admin/stock");
  const { items, changes } = await apiGetAsUser<StockPage>("/admin/stock");

  return (
    <div className="shell pt-6">
      <AdminNav current="/admin/stock" />
      <h1 className="display mt-8 text-3xl md:text-4xl">Stock</h1>
      <p className="mt-2 text-muted-foreground">What runs out first is on top. Pieces on hold belong to orders that are not paid yet.</p>
      <div className="mt-8 grid gap-12 lg:grid-cols-[1fr_22rem] lg:gap-16">
        <ul className="divide-y border-y">
          {items.map((item) => {
            const available = item.stock - item.reserved;
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3">
                <div className="relative size-14 shrink-0 overflow-hidden rounded-sm bg-muted">
                  <Image src={item.imageUrl} alt="" fill sizes="56px" className="object-cover" />
                </div>
                <div className="min-w-40 flex-1">
                  <h2 className="font-semibold">{item.name}</h2>
                  <p className="text-sm tabular-nums">
                    <span className={cn(available <= LOW && "font-semibold text-destructive")}>
                      {available === 0 ? "Sold out" : `${available} to sell`}
                    </span>
                    {item.reserved > 0 && `, ${item.reserved} on hold`}
                    {!item.isActive && ", hidden from the shop"}
                  </p>
                </div>
                <StockEditor item={item} />
              </li>
            );
          })}
        </ul>
        <section aria-labelledby="changes-title" className="h-fit">
          <h2 id="changes-title" className="text-lg font-semibold">
            Latest changes by hand
          </h2>
          {changes.length === 0 && <p className="mt-3 text-muted-foreground">Nobody has changed the stock yet.</p>}
          <ol className="mt-3 space-y-4">
            {changes.map((change) => (
              <li key={change.id}>
                <p>
                  <strong className="tabular-nums">{change.change > 0 ? `+${change.change}` : change.change}</strong> {change.product}, now{" "}
                  {change.stockAfter}
                </p>
                <p className="text-sm text-muted-foreground">
                  {STOCK_REASONS[change.reason]}, {formatDateTime(change.createdAt)}
                  {change.by && ` by ${change.by}`}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

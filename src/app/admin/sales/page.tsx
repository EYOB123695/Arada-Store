import type { Metadata } from "next";
import Link from "next/link";
import AdminNav from "@/components/admin/AdminNav";
import { EndSale, SaleForm } from "@/components/admin/SaleEditor";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/orders";
import { apiGetAsUser, requireAdmin } from "@/lib/session";
import type { AdminSale, StockPage } from "@/lib/types";

export const metadata: Metadata = { title: "Sales" };

const PHASES: Record<AdminSale["phase"], string> = { upcoming: "Not started", live: "On now", over: "Over" };

export default async function AdminSalesPage() {
  await requireAdmin("/admin/sales");
  const [{ items: sales }, stock] = await Promise.all([apiGetAsUser<{ items: AdminSale[] }>("/admin/sales"), apiGetAsUser<StockPage>("/admin/stock")]);
  const products = stock.items
    .filter(({ isActive, stock: pieces, reserved }) => isActive && pieces > reserved)
    .map(({ id, name, stock: pieces, reserved }) => ({ id, name, available: pieces - reserved }))
    .toSorted((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="shell pt-6">
      <AdminNav current="/admin/sales" />
      <h1 className="display mt-8 text-3xl md:text-4xl">Flash sales</h1>
      <p className="mt-2 text-muted-foreground">Shoppers wait in a queue and are let in a few at a time.</p>
      <div className="mt-8 grid gap-12 lg:grid-cols-[1fr_24rem] lg:gap-16">
        <section aria-labelledby="list-title">
          <h2 id="list-title" className="text-lg font-semibold">
            All sales
          </h2>
          {sales.length === 0 && <p className="mt-3 text-muted-foreground">There has been no sale yet.</p>}
          <ul className="mt-3 divide-y border-y empty:hidden">
            {sales.map((sale) => (
              <li key={sale.id} className="space-y-3 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <h3 className="font-semibold">
                    <Link href={`/sales/${sale.id}`} className="rounded-sm underline underline-offset-4">
                      {sale.product}
                    </Link>
                  </h3>
                  <p className="font-semibold">{PHASES[sale.phase]}</p>
                </div>
                <p className="text-muted-foreground tabular-nums">
                  {formatMoney(sale.priceMinor)}, {formatDateTime(sale.startsAt)} to {formatDateTime(sale.endsAt)}, at most {sale.perCustomer} each,{" "}
                  {sale.admitPerMinute} let in a minute
                </p>
                <p className="tabular-nums">
                  {sale.paid} of {sale.quantity} paid, {sale.held} on hold, {sale.joined} joined, {sale.phase === "over" ? 0 : sale.waiting} waiting
                </p>
                {sale.phase !== "over" && <EndSale id={sale.id} product={sale.product} />}
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="new-title" className="h-fit rounded-md bg-surface p-5">
          <h2 id="new-title" className="text-lg font-semibold">
            New sale
          </h2>
          <SaleForm products={products} />
        </section>
      </div>
    </div>
  );
}

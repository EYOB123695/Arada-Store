import type { Metadata } from "next";
import Link from "next/link";
import AdminNav from "@/components/admin/AdminNav";
import StatusLabel from "@/components/orders/StatusLabel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/orders";
import { apiGetOrNotFound, requireAdmin } from "@/lib/session";
import type { AdminOrderPage, OrderView } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Orders to handle" };

const VIEWS: { view: OrderView; label: string; empty: string }[] = [
  { view: "to_pack", label: "To pack", empty: "Nothing to pack. New orders appear here as soon as they are paid." },
  { view: "to_ship", label: "To send", empty: "Nothing is packed and waiting for a driver." },
  { view: "on_the_way", label: "On the way", empty: "No driver is on the way." },
  { view: "refunds", label: "Refunds", empty: "We owe nobody money." },
  { view: "all", label: "All", empty: "No order found." },
];

export default async function AdminOrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  await requireAdmin("/admin/orders");
  const raw = await searchParams;
  const number = typeof raw.number === "string" ? raw.number.trim() : "";
  const view = number ? VIEWS[4]! : (VIEWS.find((entry) => entry.view === raw.view) ?? VIEWS[0]!);
  const query = new URLSearchParams({ view: view.view });
  if (number) query.set("number", number);
  if (typeof raw.after === "string") query.set("after", raw.after);
  // Letters instead of a number would be refused by the API. For the team that is simply "no such order".
  const isNumber = !number || /^\d{1,9}$/.test(number);
  const { items, next, counts } = await apiGetOrNotFound<AdminOrderPage>(`/admin/orders?${isNumber ? query : "view=to_pack"}`);
  const orders = isNumber ? items : [];

  return (
    <div className="shell pt-6">
      <AdminNav current="/admin/orders" />
      <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <h1 className="display text-3xl md:text-4xl">Orders</h1>
        <form action="/admin/orders" role="search" aria-label="Orders" className="flex gap-2">
          <Input name="number" defaultValue={number} inputMode="numeric" aria-label="Order number" placeholder="Order number" className="h-11 w-40" />
          <Button variant="outline">Find</Button>
        </form>
      </div>
      <nav aria-label="Lists" className="mt-5 flex flex-wrap gap-2">
        {VIEWS.map((entry) => (
          <Link
            key={entry.view}
            href={`/admin/orders?view=${entry.view}`}
            aria-current={entry === view ? "page" : undefined}
            className={cn("flex h-11 items-center gap-2 rounded-md border border-input px-4 font-semibold hover:bg-muted", entry === view && "border-primary bg-primary text-primary-foreground hover:bg-primary")}
          >
            {entry.label}
            {entry.view !== "all" && <span className="font-normal tabular-nums">{counts[entry.view]}</span>}
          </Link>
        ))}
      </nav>
      {orders.length === 0 ? (
        <p className="mt-10 text-lg text-muted-foreground">{view.empty}</p>
      ) : (
        // tabIndex lets keyboard users scroll the table sideways on a small screen.
        <div role="region" aria-label="Orders" tabIndex={0} className="mt-6 overflow-x-auto">
          <table className="w-full min-w-2xl text-left">
            <thead className="border-b text-sm text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-4 font-normal">Order</th>
                <th scope="col" className="py-2 pr-4 font-normal">Placed</th>
                <th scope="col" className="py-2 pr-4 font-normal">Customer</th>
                <th scope="col" className="py-2 pr-4 text-right font-normal">Pieces</th>
                <th scope="col" className="py-2 pr-4 text-right font-normal">Total</th>
                <th scope="col" className="py-2 font-normal">Now</th>
              </tr>
            </thead>
            <tbody className="divide-y tabular-nums">
              {orders.map((order) => (
                <tr key={order.id} className="hover:bg-muted/50">
                  <th scope="row" className="pr-4">
                    <Link href={`/admin/orders/${order.id}`} className="inline-flex h-12 items-center rounded-sm underline underline-offset-4">
                      {order.number}
                    </Link>
                  </th>
                  <td className="pr-4">{formatDateTime(order.createdAt)}</td>
                  <td className="pr-4">
                    {order.customer}, {order.subCity}
                  </td>
                  <td className="pr-4 text-right">{order.pieces}</td>
                  <td className="pr-4 text-right">{formatMoney(order.totalMinor)}</td>
                  <td>
                    <StatusLabel status={order.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {isNumber && next && (
        <Button asChild variant="outline" className="mt-6">
          <Link href={`/admin/orders?view=${view.view}&after=${next}`}>Next page</Link>
        </Button>
      )}
    </div>
  );
}

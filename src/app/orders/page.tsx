import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import MessagePage from "@/components/MessagePage";
import StatusLabel from "@/components/orders/StatusLabel";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/orders";
import { apiGetOrNotFound, requireUser } from "@/lib/session";
import type { OrderSummary } from "@/lib/types";

export const metadata: Metadata = { title: "Your orders" };

export default async function OrdersPage({ searchParams }: PageProps<"/orders">) {
  const { before } = await searchParams;
  await requireUser("/orders");
  const query = typeof before === "string" ? `?before=${encodeURIComponent(before)}` : "";
  const { items, next } = await apiGetOrNotFound<{ items: OrderSummary[]; next: number | null }>(`/orders${query}`);

  if (items.length === 0) {
    return (
      <MessagePage
        title={query ? "No older orders" : "No orders yet"}
        actions={
          <Button asChild>
            <Link href="/#products">See what we have</Link>
          </Button>
        }
      >
        <p>{query ? "You have reached the first one." : "When you buy something, you can follow it from here to your door."}</p>
      </MessagePage>
    );
  }
  return (
    <div className="shell pt-10 md:pt-14">
      <h1 className="display text-4xl md:text-5xl">Your orders</h1>
      <ul className="mt-8 max-w-4xl divide-y border-y">
        {items.map((order) => (
          <li key={order.id} className="relative flex flex-wrap items-center gap-x-6 gap-y-3 py-5 hover:bg-muted/50">
            <div className="min-w-44 flex-1">
              <h2 className="font-semibold">
                {/* The link covers the whole row, but a screen reader hears only its text. */}
                <Link href={`/orders/${order.id}`} className="rounded-sm underline-offset-4 after:absolute after:inset-0 hover:underline">
                  Order {order.number}
                </Link>
              </h2>
              <p className="text-sm text-muted-foreground">{formatDate(order.createdAt)}</p>
            </div>
            <ul className="flex gap-2">
              {order.items.slice(0, 4).map((item, index) => (
                <li key={index} className="relative size-14 overflow-hidden rounded-sm bg-muted">
                  <Image src={item.imageUrl} alt={item.name} fill sizes="56px" className="object-cover" />
                </li>
              ))}
              {order.items.length > 4 && <li className="self-center text-sm text-muted-foreground">and {order.items.length - 4} more</li>}
            </ul>
            <p className="max-sm:flex max-sm:w-full max-sm:justify-between sm:ml-auto sm:min-w-36 sm:text-right">
              <StatusLabel status={order.status} />
              <span className="block text-sm tabular-nums">{formatMoney(order.totalMinor)}</span>
            </p>
          </li>
        ))}
      </ul>
      {next && (
        <Button asChild variant="outline" className="mt-6">
          <Link href={`/orders?before=${next}`}>Older orders</Link>
        </Button>
      )}
    </div>
  );
}

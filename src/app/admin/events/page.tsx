import type { Metadata } from "next";
import Link from "next/link";
import AdminNav from "@/components/admin/AdminNav";
import { RetryEvent } from "@/components/admin/OrderActions";
import { formatDateTime, STATUS_LABELS } from "@/lib/orders";
import { apiGetAsUser, requireAdmin } from "@/lib/session";
import type { AdminEvents } from "@/lib/types";

export const metadata: Metadata = { title: "Events" };

const CONSUMERS: Record<string, string> = { receipts: "Receipt", packing: "Packing task" };

export default async function AdminEventsPage() {
  await requireAdmin("/admin/events");
  const { dead, counts } = await apiGetAsUser<AdminEvents>("/admin/events");

  return (
    <div className="shell pt-6">
      <AdminNav current="/admin/events" />
      <h1 className="display mt-8 text-3xl md:text-4xl">Order events</h1>
      <p className="mt-2 max-w-prose text-muted-foreground">
        After each step of an order, the shop writes the receipt and the packing task by itself. Work that failed too often waits here.
      </p>
      <p className="mt-6 tabular-nums">
        {counts.waiting} in the queue, {counts.dead} failed
      </p>
      <section aria-labelledby="failed-title" className="mt-10 max-w-4xl">
        <h2 id="failed-title" className="text-lg font-semibold">
          Failed
        </h2>
        {dead.length === 0 && <p className="mt-3 text-muted-foreground">Nothing failed.</p>}
        <ul className="mt-3 divide-y border-y empty:hidden">
          {dead.map((event) => {
            const work = CONSUMERS[event.consumer] ?? event.consumer;
            return (
              <li key={event.id} className="space-y-3 py-4">
                <h3 className="font-semibold">
                  {work} for{" "}
                  <Link href={`/admin/orders/${event.orderId}`} className="rounded-sm underline underline-offset-4">
                    order {event.orderNumber}
                  </Link>
                </h3>
                <p className="text-muted-foreground tabular-nums">
                  {STATUS_LABELS[event.status]}, {formatDateTime(event.createdAt)}, tried {event.attempts} times
                </p>
                {event.reason && <p className="break-words">{event.reason}</p>}
                <RetryEvent id={event.id} about={`${work} for order ${event.orderNumber}`} />
              </li>
            );
          })}
        </ul>
        {counts.dead > dead.length && <p className="mt-3 text-muted-foreground">These are the oldest {dead.length}.</p>}
      </section>
    </div>
  );
}

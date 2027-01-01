import type { Metadata } from "next";
import AdminNav from "@/components/admin/AdminNav";
import { NextStep, RefundButton } from "@/components/admin/OrderActions";
import OrderContents, { DeliveryAddress } from "@/components/orders/OrderContents";
import StatusLabel from "@/components/orders/StatusLabel";
import { formatMoney } from "@/lib/money";
import { formatDateTime, STATUS_LABELS } from "@/lib/orders";
import { apiGetOrNotFound, requireAdmin } from "@/lib/session";
import type { AdminOrder } from "@/lib/types";

export const metadata: Metadata = { title: "Order" };

const PAYMENT_LABELS: Record<string, string> = {
  starting: "Opening",
  open: "Not paid yet",
  failed: "Failed",
  succeeded: "Received",
  refund_due: "Received, must be sent back",
  refunded: "Sent back",
};

const PACKING_LABELS = { open: "Waits to be packed", packed: "Packed", cancelled: "Cancelled, the money went back" };

export default async function AdminOrderPage({ params }: PageProps<"/admin/orders/[id]">) {
  const { id } = await params;
  await requireAdmin(`/admin/orders/${encodeURIComponent(id)}`);
  const order = await apiGetOrNotFound<AdminOrder>(`/admin/orders/${encodeURIComponent(id)}`);

  return (
    <div className="shell pt-6">
      <AdminNav current="/admin/orders" />
      <h1 className="display mt-8 text-3xl md:text-4xl">Order {order.number}</h1>
      <p className="mt-2 text-lg">
        <StatusLabel status={order.status} />
      </p>
      <div className="mt-8 grid gap-12 lg:grid-cols-[1fr_24rem] lg:gap-20">
        <div className="space-y-12">
          <NextStep orderId={order.id} status={order.status} />
          <OrderContents order={order} />
          <section aria-labelledby="payments-title">
            <h2 id="payments-title" className="text-lg font-semibold">
              Payments
            </h2>
            {order.payments.length === 0 && <p className="mt-3 text-muted-foreground">Nobody opened the payment page.</p>}
            <ul className="mt-3 divide-y border-y empty:hidden">
              {order.payments.map((payment) => (
                <li key={payment.id} className="space-y-3 py-4">
                  <p className="flex flex-wrap justify-between gap-x-6">
                    <span className={payment.status === "refund_due" ? "font-semibold text-destructive" : "font-semibold"}>
                      {PAYMENT_LABELS[payment.status] ?? payment.status}
                    </span>
                    <span className="tabular-nums">{formatMoney(payment.amountMinor)}</span>
                  </p>
                  <p className="text-sm break-all text-muted-foreground">
                    {formatDateTime(payment.createdAt)}, reference {payment.reference}
                  </p>
                  {(payment.status === "refund_due" || payment.status === "succeeded") && <RefundButton paymentId={payment.id} />}
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="space-y-10">
          <DeliveryAddress contact={order.contact} />
          <section aria-labelledby="customer-title">
            <h2 id="customer-title" className="text-lg font-semibold">
              Account
            </h2>
            <p className="mt-3 break-all">{order.email}</p>
          </section>
          {(order.receiptNumber ?? order.packing) && (
            <section aria-labelledby="work-title">
              <h2 id="work-title" className="text-lg font-semibold">
                Receipt and packing
              </h2>
              {order.receiptNumber && <p className="mt-3">Receipt {order.receiptNumber}</p>}
              {order.packing && <p className="mt-3">{PACKING_LABELS[order.packing]}</p>}
            </section>
          )}
          <section aria-labelledby="history-title">
            <h2 id="history-title" className="text-lg font-semibold">
              History
            </h2>
            <ol className="mt-3 space-y-4">
              {order.history.map((event, index) => (
                <li key={index}>
                  <p className="font-semibold">{STATUS_LABELS[event.status]}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDateTime(event.at)}
                    {event.by && ` by ${event.by}`}
                  </p>
                  {event.note && <p className="mt-1 break-words">{event.note}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}

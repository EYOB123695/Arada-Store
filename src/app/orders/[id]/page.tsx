import type { Metadata } from "next";
import Link from "next/link";
import OrderContents, { DeliveryAddress } from "@/components/orders/OrderContents";
import OrderProgress from "@/components/orders/OrderProgress";
import { Button } from "@/components/ui/button";
import { formatDate, isBought, STATUS_LABELS } from "@/lib/orders";
import { apiGetOrNotFound, requireUser } from "@/lib/session";
import type { Order, OrderStatus } from "@/lib/types";

export const metadata: Metadata = { title: "Your order" };

const EXPLANATIONS: Partial<Record<OrderStatus, string>> = {
  pending_payment: "We keep your things aside for a short while. Pay to finish the order.",
  payment_failed: "The payment did not go through. You can try it again.",
  expired: "The order was not paid in time, so we put the things back on sale.",
  needs_refund: "We received your money but cannot send the goods. We will send back what you paid.",
  refunded: "We sent your money back. Your bank can take a few days to show it.",
};

export default async function OrderPage({ params }: PageProps<"/orders/[id]">) {
  const { id } = await params;
  await requireUser(`/orders/${encodeURIComponent(id)}`);
  const order = await apiGetOrNotFound<Order>(`/orders/${encodeURIComponent(id)}`);
  const canPay = order.status === "pending_payment" || order.status === "payment_failed";

  return (
    <div className="shell pt-10 md:pt-14">
      <Link href="/orders" className="rounded-sm underline underline-offset-4">
        All your orders
      </Link>
      <h1 className="display mt-3 text-4xl md:text-5xl">Order {order.number}</h1>
      <p className="mt-2 text-muted-foreground">Placed on {formatDate(order.createdAt)}</p>
      {order.receiptNumber && <p className="text-muted-foreground">Receipt {order.receiptNumber}</p>}

      <div className="mt-10 max-w-4xl">
        {isBought(order.status) ? (
          <OrderProgress order={order} />
        ) : (
          <div className="space-y-4">
            <p className="text-xl font-semibold">{STATUS_LABELS[order.status]}</p>
            <p className="max-w-prose text-muted-foreground">{EXPLANATIONS[order.status]}</p>
            {canPay && (
              <Button asChild>
                <Link href={`/checkout/success?order=${order.id}`}>Go to the payment</Link>
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="mt-12 grid max-w-4xl gap-12 md:grid-cols-[1fr_16rem]">
        <OrderContents order={order} />
        <DeliveryAddress contact={order.contact} />
      </div>
    </div>
  );
}

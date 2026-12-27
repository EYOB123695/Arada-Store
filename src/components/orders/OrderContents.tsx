import Image from "next/image";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import type { Order } from "@/lib/types";

export default function OrderContents({ order }: { order: Pick<Order, "items" | "totalMinor"> }) {
  return (
    <section aria-labelledby="contents-title">
      <h2 id="contents-title" className="text-lg font-semibold">
        What was ordered
      </h2>
      <ul className="mt-3 divide-y border-y">
        {order.items.map((item) => (
          <li key={item.productId} className="flex items-center gap-4 py-3">
            <div className="relative size-16 shrink-0 overflow-hidden rounded-sm bg-muted">
              <Image src={item.imageUrl} alt="" fill sizes="64px" className="object-cover" />
            </div>
            <div className="min-w-0 flex-1">
              <Link href={`/products/${item.slug}`} className="rounded-sm font-semibold underline-offset-4 hover:underline">
                {item.name}
              </Link>
              <p className="text-sm text-muted-foreground tabular-nums">
                {item.quantity} × {formatMoney(item.unitPriceMinor)}
              </p>
            </div>
            <p className="tabular-nums">{formatMoney(item.unitPriceMinor * item.quantity)}</p>
          </li>
        ))}
      </ul>
      <p className="flex items-baseline justify-between pt-4 text-lg font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{formatMoney(order.totalMinor)}</span>
      </p>
    </section>
  );
}

export function DeliveryAddress({ contact }: Pick<Order, "contact">) {
  return (
    <section aria-labelledby="address-title">
      <h2 id="address-title" className="text-lg font-semibold">
        Where it goes
      </h2>
      <address className="mt-3 leading-relaxed break-words not-italic">
        {contact.name}
        <br />
        {contact.addressLine}
        <br />
        {contact.subCity}, Addis Ababa
        <br />
        {contact.phone}
      </address>
    </section>
  );
}

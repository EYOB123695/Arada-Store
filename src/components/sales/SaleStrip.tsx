import Image from "next/image";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { formatDate, formatDateTime, formatTime } from "@/lib/orders";
import type { Sale } from "@/lib/types";

/** Only the time, unless the sale runs past midnight. */
export const saleEnd = ({ startsAt, endsAt }: Sale): string => (formatDate(startsAt) === formatDate(endsAt) ? formatTime(endsAt) : formatDateTime(endsAt));

export const saleTime = (sale: Sale): string =>
  sale.phase === "upcoming" ? `starts ${formatDate(sale.startsAt)} at ${formatTime(sale.startsAt)}` : `until ${saleEnd(sale)}`;

/** The flash sales of today and the next days, on the front page. Shows nothing when there are none. */
export default function SaleStrip({ sales }: { sales: Sale[] }) {
  const open = sales.filter(({ phase }) => phase !== "sold_out");
  if (open.length === 0) return null;
  return (
    <section aria-labelledby="sales-title" className="shell pt-12">
      <h2 id="sales-title" className="display text-2xl md:text-3xl">
        Flash sale
      </h2>
      <ul className="mt-5 divide-y border-y">
        {open.map((sale) => (
          <li key={sale.id}>
            <Link href={`/sales/${sale.id}`} className="group flex items-center gap-4 py-3">
              <span className="relative size-16 shrink-0 overflow-hidden rounded-sm bg-muted">
                <Image src={sale.product.imageUrl} alt="" fill sizes="64px" className="object-cover" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold underline-offset-4 group-hover:underline">{sale.product.name}</span>
                <span className="text-muted-foreground">
                  {sale.quantity} pieces, {saleTime(sale)}
                </span>
              </span>
              <span className="text-lg font-semibold tabular-nums">{formatMoney(sale.priceMinor)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

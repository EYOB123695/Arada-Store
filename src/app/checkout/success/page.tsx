import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PaymentResult from "@/components/PaymentResult";
import { apiGetOrNotFound, requireUser } from "@/lib/session";
import type { Order } from "@/lib/types";

export const metadata: Metadata = { title: "Payment" };

/** Chapa sends everyone back here, paid or not. What it shows comes from the saved order, never from the address. */
export default async function PaymentResultPage({ searchParams }: PageProps<"/checkout/success">) {
  const { order: id } = await searchParams;
  if (typeof id !== "string") notFound();
  await requireUser(`/checkout/success?order=${encodeURIComponent(id)}`);
  return <PaymentResult initialOrder={await apiGetOrNotFound<Order>(`/orders/${encodeURIComponent(id)}`)} />;
}

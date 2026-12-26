import type { Metadata } from "next";
import PaymentResult from "@/components/PaymentResult";

export const metadata: Metadata = { title: "Payment" };

export default async function PaymentResultPage({ searchParams }: PageProps<"/checkout/success">) {
  const { tx_ref } = await searchParams;
  return <PaymentResult reference={typeof tx_ref === "string" ? tx_ref : ""} />;
}

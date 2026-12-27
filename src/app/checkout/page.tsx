import type { Metadata } from "next";
import CheckoutView from "@/components/CheckoutView";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Checkout" };

export default async function CheckoutPage() {
  return <CheckoutView user={await requireUser("/checkout")} />;
}

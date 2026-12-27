"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import MessagePage from "@/components/MessagePage";
import { Button } from "@/components/ui/button";
import { useCartStore } from "@/store/useCartStore";

type State = "checking" | "paid" | "unconfirmed";

/** Says "paid" only after Chapa confirms it. */
export default function PaymentResult({ reference }: { reference: string }) {
  const [state, setState] = useState<State>(reference ? "checking" : "unconfirmed");

  useEffect(() => {
    if (!reference) return;
    const abort = new AbortController();
    fetch(`/api/chapa/verify?tx_ref=${encodeURIComponent(reference)}`, { signal: abort.signal })
      .then(async (response) => {
        const body = (await response.json()) as { data?: { status?: string } };
        const paid = response.ok && body.data?.status === "success";
        if (paid) useCartStore.getState().clearCart();
        setState(paid ? "paid" : "unconfirmed");
      })
      .catch(() => {
        if (!abort.signal.aborted) setState("unconfirmed");
      });
    return () => abort.abort();
  }, [reference]);

  return (
    <div aria-live="polite">
      {state === "checking" && (
        <MessagePage title="Checking your payment">
          <p>This takes a few seconds. Please keep the page open.</p>
        </MessagePage>
      )}
      {state === "paid" && (
        <MessagePage
          title="Payment received"
          actions={
            <Button asChild>
              <Link href="/#products">Keep shopping</Link>
            </Button>
          }
        >
          <p>Thank you. Chapa confirmed your payment.</p>
          <p>
            Reference <span className="font-semibold text-foreground break-all">{reference}</span>
          </p>
        </MessagePage>
      )}
      {state === "unconfirmed" && (
        <MessagePage
          title="We could not confirm a payment"
          actions={
            <Button asChild>
              <Link href="/cart">Back to your cart</Link>
            </Button>
          }
        >
          <p>If money left your account, keep the message from your bank and do not pay again yet.</p>
          {reference && (
            <p>
              Reference <span className="font-semibold text-foreground break-all">{reference}</span>
            </p>
          )}
        </MessagePage>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import MessagePage from "@/components/MessagePage";
import { Button } from "@/components/ui/button";
import { ApiProblem, callApi } from "@/lib/browser-api";
import { forgetCheckoutAttempt, openPayment } from "@/lib/checkout";
import { formatMoney } from "@/lib/money";
import type { Order } from "@/lib/types";
import { useCartStore } from "@/store/useCartStore";

// Mobile money can take a little while to arrive. After these waits we stop and say what we know.
const CHECK_DELAYS_MS = [0, 2000, 4000, 8000, 12000];

export default function PaymentResult({ initialOrder }: { initialOrder: Order }) {
  const [order, setOrder] = useState(initialOrder);
  const [checking, setChecking] = useState(initialOrder.status === "pending_payment");
  const [round, setRound] = useState(0);
  const isPaid = order.status === "paid";

  useEffect(() => {
    if (initialOrder.status !== "pending_payment") return;
    let stopped = false;
    void (async () => {
      for (const delay of CHECK_DELAYS_MS) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (stopped) return;
        const latest = await callApi<Order>("POST", `/orders/${initialOrder.id}/payment/check`).catch(() => null);
        if (stopped) return;
        if (latest) setOrder(latest);
        if (latest && latest.status !== "pending_payment") break;
      }
      setChecking(false);
    })();
    return () => {
      stopped = true;
    };
  }, [initialOrder, round]);

  useEffect(() => {
    if (!isPaid) return;
    useCartStore.getState().clearCart();
    forgetCheckoutAttempt();
  }, [isPaid]);

  return (
    <div aria-live="polite">
      {isPaid ? (
        <MessagePage
          title="Payment received"
          actions={
            <Button asChild>
              <Link href="/#products">Keep shopping</Link>
            </Button>
          }
        >
          <p>
            Thank you. Order <strong className="text-foreground">{order.number}</strong> is paid: {formatMoney(order.totalMinor)}.
          </p>
          <p>
            It goes to {order.contact.addressLine}, {order.contact.subCity}.
          </p>
        </MessagePage>
      ) : checking ? (
        <MessagePage title="Checking your payment">
          <p>We are asking Chapa about order {order.number}. This can take up to half a minute.</p>
        </MessagePage>
      ) : (
        <NotPaidYet
          order={order}
          onCheckAgain={() => {
            setChecking(true);
            setRound(round + 1);
          }}
        />
      )}
    </div>
  );
}

function NotPaidYet({ order, onCheckAgain }: { order: Order; onCheckAgain: () => void }) {
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });

  async function pay() {
    setState({ busy: true });
    try {
      window.location.assign(await openPayment(order.id));
    } catch (error) {
      setState({ busy: false, error: error instanceof ApiProblem ? error.message : "The payment page did not open. Try again." });
    }
  }

  return (
    <MessagePage
      title="Not paid yet"
      actions={
        <>
          <Button onClick={onCheckAgain}>Check again</Button>
          <Button variant="outline" disabled={state.busy} onClick={pay}>
            {state.busy ? "Opening the payment page…" : `Pay ${formatMoney(order.totalMinor)}`}
          </Button>
        </>
      }
    >
      <p>
        Order <strong className="text-foreground">{order.number}</strong> is saved, but Chapa has not confirmed a payment for it.
      </p>
      <p>If money already left your account, check again in a few minutes before you pay a second time.</p>
      {state.error && (
        <p role="alert" className="font-medium text-destructive">
          {state.error}
        </p>
      )}
    </MessagePage>
  );
}

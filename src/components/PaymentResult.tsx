"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import MessagePage from "@/components/MessagePage";
import { Button } from "@/components/ui/button";
import { ApiProblem, callApi } from "@/lib/browser-api";
import { forgetCheckoutAttempt, openPayment } from "@/lib/checkout";
import { formatMoney } from "@/lib/money";
import { formatTime, isBought } from "@/lib/orders";
import type { Order } from "@/lib/types";
import { useCartStore } from "@/store/useCartStore";

// Mobile money can take a little while to arrive. After these waits we stop and say what we know.
const CHECK_DELAYS_MS = [0, 2000, 4000, 8000, 12000];

export default function PaymentResult({ initialOrder }: { initialOrder: Order }) {
  const [order, setOrder] = useState(initialOrder);
  const [checking, setChecking] = useState(initialOrder.status === "pending_payment");
  const [round, setRound] = useState(0);
  const isPaid = isBought(order.status);
  // A failed payment can be tried again, so that order is still the same purchase.
  const isOver = order.status !== "pending_payment" && order.status !== "payment_failed";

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
    // The next checkout must start a new order instead of finding this one.
    const justBought = isOver && forgetCheckoutAttempt();
    // Opening the page of an old order must not empty a new cart.
    if (justBought && isPaid) useCartStore.getState().clearCart();
  }, [isOver, isPaid]);

  return (
    <div aria-live="polite">
      {isPaid ? (
        <MessagePage
          title="Payment received"
          actions={
            <>
              <Button asChild>
                <Link href={`/orders/${order.id}`}>Follow your order</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/#products">Keep shopping</Link>
              </Button>
            </>
          }
        >
          <p>
            Thank you. Order <strong className="text-foreground">{order.number}</strong> is paid: {formatMoney(order.totalMinor)}.
          </p>
          <p>
            It goes to {order.contact.addressLine}, {order.contact.subCity}.
          </p>
        </MessagePage>
      ) : order.status === "expired" ? (
        <MessagePage
          title="This order ran out of time"
          actions={
            <Button asChild>
              <Link href="/cart">Back to your cart</Link>
            </Button>
          }
        >
          <p>We keep things aside for a short while only, and order {order.number} was not paid in that time.</p>
          <p>Your cart is still here. If you paid in the last few minutes, wait a little and reload this page.</p>
        </MessagePage>
      ) : order.status === "needs_refund" ? (
        <MessagePage title="We owe you a refund">
          <p>
            We received money for order {order.number} but cannot send the goods. Either it came too late and someone else bought
            the last piece, or the amount was not right.
          </p>
          <p>We will send back what you paid.</p>
        </MessagePage>
      ) : order.status === "refunded" ? (
        <MessagePage title="Your money is on its way back">
          <p>Order {order.number} was refunded. Your bank can take a few days to show it.</p>
        </MessagePage>
      ) : order.status === "payment_failed" ? (
        <PaymentFailed order={order} />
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

function usePay(orderId: string) {
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });

  async function pay() {
    setState({ busy: true });
    try {
      window.location.assign(await openPayment(orderId));
    } catch (error) {
      setState({ busy: false, error: error instanceof ApiProblem ? error.message : "The payment page did not open. Try again." });
    }
  }

  return { ...state, pay };
}

function PayError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="font-medium text-destructive">
      {message}
    </p>
  );
}

function PaymentFailed({ order }: { order: Order }) {
  const { busy, error, pay } = usePay(order.id);
  return (
    <MessagePage
      title="The payment did not go through"
      actions={
        <>
          <Button disabled={busy} onClick={pay}>
            {busy ? "Opening the payment page…" : `Pay ${formatMoney(order.totalMinor)}`}
          </Button>
          <Button asChild variant="outline">
            <Link href="/cart">Back to your cart</Link>
          </Button>
        </>
      }
    >
      <p>Chapa says the payment for order {order.number} failed or was cancelled.</p>
      <p>You can try again, but we no longer keep your things aside, so someone else may buy them first.</p>
      <PayError message={error} />
    </MessagePage>
  );
}

function NotPaidYet({ order, onCheckAgain }: { order: Order; onCheckAgain: () => void }) {
  const { busy, error, pay } = usePay(order.id);
  return (
    <MessagePage
      title="Not paid yet"
      actions={
        <>
          <Button onClick={onCheckAgain}>Check again</Button>
          <Button variant="outline" disabled={busy} onClick={pay}>
            {busy ? "Opening the payment page…" : `Pay ${formatMoney(order.totalMinor)}`}
          </Button>
        </>
      }
    >
      <p>
        Order <strong className="text-foreground">{order.number}</strong> is saved, but Chapa has not confirmed a payment for it.
        {order.expiresAt && ` We keep your things aside until ${formatTime(order.expiresAt)}.`}
      </p>
      <p>If money already left your account, check again in a few minutes before you pay a second time.</p>
      <PayError message={error} />
    </MessagePage>
  );
}

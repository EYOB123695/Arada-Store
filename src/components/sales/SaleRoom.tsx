"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AddressForm, { type Address } from "@/components/AddressForm";
import QuantityStepper from "@/components/QuantityStepper";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ApiProblem, callApi } from "@/lib/browser-api";
import { openPayment, placeSaleOrder } from "@/lib/checkout";
import type { Sale, SalePlace, User } from "@/lib/types";

const RETRY_SECONDS = 8;

/** Counts on from the time of the server. The clock of the browser may be wrong, but it runs at the right speed. */
function useServerTime(serverTime: string): number {
  const start = Date.parse(serverTime);
  const [now, setNow] = useState(start);
  useEffect(() => {
    const opened = performance.now();
    const timer = setInterval(() => setNow(start + performance.now() - opened), 1000);
    return () => clearInterval(timer);
  }, [start]);
  return now;
}

function clockText(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  const parts = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60].map((part) => String(part).padStart(2, "0"));
  return (parts[0] === "00" ? parts.slice(1) : parts).join(":");
}

/** Keeps the shopper's place up to date. The server says when to ask again, so a long queue asks less often. */
function usePlace(saleId: string, signedIn: boolean) {
  const [answer, setAnswer] = useState<{ place: SalePlace }>();
  const [failures, setFailures] = useState(0);

  useEffect(() => {
    if (!signedIn) return;
    let seconds: number | undefined = 0;
    if (failures > 0) seconds = RETRY_SECONDS;
    else if (answer) seconds = answer.place.state === "admitted" ? answer.place.secondsLeft! + 1 : answer.place.askAgainSeconds;
    if (seconds === undefined) return;
    let stopped = false;
    // A little random, so that browsers that started together do not keep asking together.
    const wait = seconds * 1000 * (answer?.place.state === "admitted" ? 1 : 0.8 + Math.random() * 0.4);
    const timer = setTimeout(() => {
      callApi<SalePlace>("GET", `/sales/${saleId}/place`).then(
        (place) => {
          if (stopped) return;
          setFailures(0);
          setAnswer({ place });
        },
        () => {
          if (stopped) return;
          setFailures((count) => count + 1);
        },
      );
    }, wait);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [saleId, signedIn, answer, failures]);

  /** `stale`: the last question got no answer, so what we show is a little old. */
  return { place: answer?.place, stale: failures > 0, setPlace: (place: SalePlace) => setAnswer({ place }) };
}

interface SaleRoomProps {
  initialSale: Sale;
  serverTime: string;
  user: User | null;
}

/** The queue of a flash sale: wait for the start, wait for your turn, order. */
export default function SaleRoom({ initialSale, serverTime, user }: SaleRoomProps) {
  const router = useRouter();
  const now = useServerTime(serverTime);
  const { place, stale, setPlace } = usePlace(initialSale.id, user !== null);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sale = place?.sale ?? initialSale;
  const untilStart = (Date.parse(sale.startsAt) - now) / 1000;
  const isOver = sale.phase === "over" || now >= Date.parse(sale.endsAt);

  async function join() {
    setJoining(true);
    setError(null);
    try {
      setPlace(await joinQueue(sale.id));
    } catch (problem) {
      if (problem instanceof ApiProblem && problem.status === 401) return router.push(`/login?next=/sales/${sale.id}`);
      setError(problem instanceof ApiProblem ? problem.message : "You did not get a place. Try again.");
    } finally {
      setJoining(false);
    }
  }

  const panel = (title: string, children?: React.ReactNode) => (
    <section aria-label="Your place" className="space-y-4 rounded-md bg-surface p-5 sm:p-6">
      <div role="status">
        <h2 className="text-xl font-semibold">{title}</h2>
      </div>
      {children}
      {error && <Notice>{error}</Notice>}
      {stale && <p className="font-medium text-destructive">The shop does not answer right now. You keep your place, and we try again.</p>}
    </section>
  );
  const joinButton = (label: string) => (
    <Button size="lg" disabled={joining} onClick={() => void join()}>
      {joining ? "One moment…" : label}
    </Button>
  );

  if (place?.state === "ordered" && place.orderId) {
    return panel(
      "You ordered in this sale",
      <>
        <p>If you have not paid yet, do it soon. Unpaid pieces go to the next person.</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link href={`/orders/${place.orderId}`}>See your order</Link>
          </Button>
          {!isOver && sale.phase === "live" && Boolean(place.allowance) && (
            <Button variant="outline" disabled={joining} onClick={() => void join()}>
              Queue for another one
            </Button>
          )}
        </div>
      </>,
    );
  }
  if (isOver) return panel("This sale is over");
  if (sale.phase === "sold_out") return panel("Sold out", <p>Every piece of this sale is paid for.</p>);
  if (untilStart > 0) {
    return panel(
      "The sale has not started yet",
      <>
        {/* A timer that is read out every second would make the page unusable. */}
        <p role="timer" aria-live="off" className="display text-5xl tabular-nums">
          {clockText(untilStart)}
        </p>
        <p>
          When it starts, a button to join the queue appears here. First come, first served.
          {!user && " You need an account, so sign in before it starts."}
        </p>
        {!user && <SignIn saleId={sale.id} />}
      </>,
    );
  }
  if (!user) return panel("The sale is on", <><p>Sign in to get a place in the queue.</p><SignIn saleId={sale.id} /></>);
  if (!place) return stale ? panel("Looking for your place") : panel("Looking for your place…");

  if (place.state === "none") {
    return panel(
      "The sale is on",
      <>
        <p>
          {sale.left} of {sale.quantity} pieces left, {sale.waiting} waiting. First come, first served.
        </p>
        {joinButton("Join the queue")}
      </>,
    );
  }
  if (place.state === "elsewhere") {
    return panel("You are in the queue in another browser", <><p>You have one place for your account. You can keep it and go on here.</p>{joinButton("Go on here")}</>);
  }
  if (place.state === "missed") {
    return panel("Your turn is over", <><p>You did not order in time, so the next person got the turn. You can join again at the end of the queue.</p>{joinButton("Join again")}</>);
  }
  if (place.state === "waiting") {
    const position = place.position ?? 1;
    return panel(
      position === 1 ? "You are next" : `You are number ${position.toLocaleString("en-ET")} in the queue`,
      <>
        <p>
          {sale.left === 0
            ? "All pieces are on hold for people who are paying now. When someone does not pay, the next person in the queue gets the piece."
            : position > sale.left
              ? `There are ${sale.left} pieces left, so you get one only if people before you do not buy.`
              : `There are ${sale.left} pieces left.`}
        </p>
        <p className="text-muted-foreground">Keep this page open. It tells you when it is your turn, and then you have 3 minutes to order.</p>
      </>,
    );
  }
  return panel("It is your turn", <SaleCheckout key={place.admission} place={place} user={user} onRefused={() => void callApi<SalePlace>("GET", `/sales/${sale.id}/place`).then(setPlace, () => {})} />);
}

function SignIn({ saleId }: { saleId: string }) {
  return (
    <Button asChild size="lg">
      <Link href={`/login?next=/sales/${saleId}`}>Sign in</Link>
    </Button>
  );
}

/** Someone who clicks in the very second of the start may be a moment too early for the server. */
async function joinQueue(saleId: string): Promise<SalePlace> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await callApi<SalePlace>("POST", `/sales/${saleId}/place`);
    } catch (error) {
      if (!(error instanceof ApiProblem) || error.code !== "sale_not_started" || attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

function SaleCheckout({ place, user, onRefused }: { place: SalePlace; user: User; onRefused: () => void }) {
  const router = useRouter();
  const { sale, admission = "", secondsLeft = 0, allowance = 1 } = place;
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const max = Math.max(1, Math.min(allowance, sale.left));

  async function pay(contact: Address) {
    setError(null);
    try {
      const order = await placeSaleOrder(sale.id, { quantity, contact, expectedTotalMinor: sale.priceMinor * quantity, admission });
      window.location.assign(await openPayment(order.id));
      // Stay in the "opening" state until the browser leaves the page.
      await new Promise(() => {});
    } catch (problem) {
      if (problem instanceof ApiProblem && problem.status === 401) return router.push(`/login?next=/sales/${sale.id}`);
      // The turn may be gone or the sale over. Ask, so that the page shows what is true now.
      if (problem instanceof ApiProblem && problem.status === 409) onRefused();
      setError(problem instanceof ApiProblem ? problem.message : "The payment page did not open. You have not been charged. Try again.");
    }
  }

  return (
    <div className="space-y-6">
      <p>
        Order within <TurnClock seconds={secondsLeft} />. After that, the next person gets the turn.
      </p>
      {max > 1 && (
        <div className="flex items-center gap-4">
          <span className="font-semibold">Quantity</span>
          <QuantityStepper value={quantity} max={max} onChange={setQuantity} label={sale.product.name} />
        </div>
      )}
      <AddressForm name={user.name} total={sale.priceMinor * quantity} error={error} onPay={pay} />
    </div>
  );
}

function TurnClock({ seconds }: { seconds: number }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const opened = performance.now();
    const timer = setInterval(() => setLeft(seconds - (performance.now() - opened) / 1000), 1000);
    return () => clearInterval(timer);
  }, [seconds]);
  return (
    <strong role="timer" aria-live="off" className="tabular-nums">
      {clockText(left)}
    </strong>
  );
}

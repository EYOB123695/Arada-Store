"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { ApiProblem, callApi } from "@/lib/browser-api";
import type { OrderStatus } from "@/lib/types";

const NEXT_STEP: Partial<Record<OrderStatus, { status: OrderStatus; action: string }>> = {
  paid: { status: "packed", action: "Mark as packed" },
  packed: { status: "shipped", action: "Mark as sent" },
  shipped: { status: "delivered", action: "Mark as delivered" },
};

/** Sends one change, then loads the page again so that it shows what the server knows now. */
function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [isRefreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function run(path: string, body?: object) {
    setBusy(true);
    setError(null);
    try {
      await callApi("POST", path, body);
      return true;
    } catch (problem) {
      setError(problem instanceof ApiProblem ? problem.message : "Nothing was changed. Try again.");
      return false;
    } finally {
      setBusy(false);
      startRefresh(() => router.refresh());
    }
  }
  return { run, busy: busy || isRefreshing, error };
}

export function NextStep({ orderId, status }: { orderId: string; status: OrderStatus }) {
  const { run, busy, error } = useAction();
  const [note, setNote] = useState("");
  const next = NEXT_STEP[status];
  if (!next) return error && <Notice>{error}</Notice>;

  return (
    <form
      className="max-w-md space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void run(`/admin/orders/${orderId}/status`, { status: next.status, note }).then((done) => done && setNote(""));
      }}
    >
      <Field label="Note for the team" hint="Not needed. Customers never see it." maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
      {error && <Notice>{error}</Notice>}
      <Button disabled={busy}>{busy ? "Saving…" : next.action}</Button>
    </form>
  );
}

export function RefundButton({ paymentId }: { paymentId: string }) {
  const { run, busy, error } = useAction();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button variant="outline" onClick={() => setAsking(true)}>
        Mark as refunded
      </Button>
    );
  }
  return (
    <div className="space-y-3">
      <p>This does not send any money. Did you already send it back in the Chapa dashboard?</p>
      {error && <Notice>{error}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button disabled={busy} onClick={() => void run(`/admin/payments/${paymentId}/refunded`)}>
          {busy ? "Saving…" : "Yes, it is sent back"}
        </Button>
        <Button variant="outline" onClick={() => setAsking(false)}>
          Not yet
        </Button>
      </div>
    </div>
  );
}

export function RetryEvent({ id, about }: { id: number; about: string }) {
  const { run, busy, error } = useAction();
  return (
    <div className="space-y-3">
      {error && <Notice>{error}</Notice>}
      <Button variant="outline" disabled={busy} aria-label={`Try again: ${about}`} onClick={() => void run(`/admin/events/${id}/retry`)}>
        {busy ? "Saving…" : "Try again"}
      </Button>
    </div>
  );
}

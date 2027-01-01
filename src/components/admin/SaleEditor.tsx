"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { ApiProblem, callApi } from "@/lib/browser-api";

/** Sends a change and loads the page again. Returns true when it worked. */
function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(path: string, body?: object): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await callApi("POST", path, body);
      router.refresh();
      return true;
    } catch (problem) {
      const fields = problem instanceof ApiProblem && Array.isArray(problem.details) ? (problem.details as { message: string }[]) : [];
      setError(fields[0]?.message ?? (problem instanceof ApiProblem ? problem.message : "Nothing was changed. Try again."));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { save, busy, error };
}

export function SaleForm({ products }: { products: { id: number; name: string; available: number }[] }) {
  const { save, busy, error } = useSave();
  // One id per sale. Sending the same form twice starts one sale.
  const saleId = useRef<string | null>(null);

  async function create(form: HTMLFormElement) {
    const data = new FormData(form);
    const number = (name: string) => Number(data.get(name));
    const startsAt = data.get("startsAt");
    saleId.current ??= crypto.randomUUID();
    const done = await save("/admin/sales", {
      id: saleId.current,
      productId: number("productId"),
      priceMinor: Math.round(number("price") * 100),
      quantity: number("quantity"),
      perCustomer: number("perCustomer"),
      admitPerMinute: number("admitPerMinute"),
      minutes: number("minutes"),
      // The field has no time zone. The browser of the admin knows which one is meant.
      startsAt: typeof startsAt === "string" && startsAt ? new Date(startsAt).toISOString() : undefined,
    });
    if (!done) return;
    saleId.current = null;
    form.reset();
  }

  return (
    <form
      aria-label="New sale"
      className="mt-4 space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void create(event.currentTarget);
      }}
    >
      <SelectField label="Product" name="productId" required>
        <option value="">Choose one</option>
        {products.map(({ id, name, available }) => (
          <option key={id} value={id}>
            {name} ({available} to sell)
          </option>
        ))}
      </SelectField>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Price in birr" name="price" type="number" min={0.01} step={0.01} required />
        <Field label="Pieces" name="quantity" type="number" min={1} required />
        <Field label="Most per person" name="perCustomer" type="number" min={1} max={20} defaultValue={1} required />
        <Field label="Let in a minute" name="admitPerMinute" type="number" min={1} max={6000} defaultValue={60} required />
      </div>
      <Field label="Start" name="startsAt" type="datetime-local" hint="Time on your own clock. Empty means now." />
      <Field label="Length in minutes" name="minutes" type="number" min={1} max={10080} defaultValue={60} required />
      {error && <Notice>{error}</Notice>}
      <Button disabled={busy}>{busy ? "Saving…" : "Create sale"}</Button>
    </form>
  );
}

export function EndSale({ id, product }: { id: string; product: string }) {
  const { save, busy, error } = useSave();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button variant="outline" aria-label={`End now: sale of ${product}`} onClick={() => setAsking(true)}>
        End now
      </Button>
    );
  }
  return (
    <div className="space-y-3">
      <p>Nobody can order any more after this. Pieces that are on hold can still be paid.</p>
      {error && <Notice>{error}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button disabled={busy} onClick={() => void save(`/admin/sales/${id}/end`)}>
          {busy ? "Saving…" : "Yes, end it"}
        </Button>
        <Button variant="outline" onClick={() => setAsking(false)}>
          Keep it running
        </Button>
      </div>
    </div>
  );
}

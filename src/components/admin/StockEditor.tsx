"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { ApiProblem, callApi } from "@/lib/browser-api";
import { STOCK_REASONS } from "@/lib/stock";
import type { StockItem } from "@/lib/types";

export default function StockEditor({ item }: { item: StockItem }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One id per change. A retry sends the same id, so the server counts the pieces once.
  const changeId = useRef<string | null>(null);

  async function save(form: FormData) {
    setBusy(true);
    setError(null);
    changeId.current ??= crypto.randomUUID();
    try {
      await callApi("POST", `/admin/stock/${item.id}`, { id: changeId.current, change: Number(form.get("change")), reason: form.get("reason") });
      changeId.current = null;
      setOpen(false);
      router.refresh();
    } catch (problem) {
      // The server said no, so the next try is a new change. Without an answer it may have worked: keep the id.
      if (problem instanceof ApiProblem && problem.status >= 400 && problem.status < 500) changeId.current = null;
      setError(problem instanceof ApiProblem ? problem.message : "Nothing was changed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button variant="outline" aria-label={`Change stock of ${item.name}`} onClick={() => setOpen(true)}>
        Change
      </Button>
    );
  }
  return (
    <form
      aria-label={`Change stock of ${item.name}`}
      className="w-full space-y-4 rounded-md bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save(new FormData(event.currentTarget));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pieces to add" name="change" type="number" step={1} required autoFocus hint="Use a minus to take away, like -2." disabled={busy} />
        <SelectField label="Why" name="reason" disabled={busy}>
          {Object.entries(STOCK_REASONS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      {error && <Notice>{error}</Notice>}
      <div className="flex gap-3">
        <Button disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

import type { QuotedItem } from "@/lib/types";

export default function QuoteProblem({ item }: { item: QuotedItem | undefined }) {
  if (!item?.problem) return null;
  const left = item.problem === "not_enough" && item.available > 0;
  return (
    <p className="font-medium text-destructive">
      {left ? `Only ${item.available} left. Lower the quantity.` : "No longer available. Remove it to continue."}
    </p>
  );
}

import { STATUS_LABELS } from "@/lib/orders";
import type { OrderStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function StatusLabel({ status }: { status: OrderStatus }) {
  const needsAttention = status === "needs_refund" || status === "payment_failed";
  const isOver = status === "expired" || status === "refunded";
  return (
    <span className={cn("font-semibold", needsAttention && "text-destructive", isOver && "font-normal text-muted-foreground")}>
      {STATUS_LABELS[status]}
    </span>
  );
}

import { cn } from "@/lib/utils";

/** Says something only when it matters: nearly gone, or gone. */
export default function StockNote({ available, className }: { available: number; className?: string }) {
  if (available > 10) return null;
  return (
    <p className={cn("font-medium", available === 0 ? "text-muted-foreground" : "text-destructive", className)}>
      {available === 0 ? "Sold out" : `Only ${available} left`}
    </p>
  );
}

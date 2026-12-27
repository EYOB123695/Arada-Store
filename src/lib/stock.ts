import type { StockReason } from "@/lib/types";

export const STOCK_REASONS: Record<StockReason, string> = {
  delivery: "New delivery",
  returned: "Came back from a customer",
  damaged: "Broken or lost",
  counted: "Counted the shelf",
};

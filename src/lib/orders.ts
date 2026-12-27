import type { OrderStatus } from "@/lib/types";

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: "Waiting for payment",
  payment_failed: "Payment failed",
  expired: "Not paid in time",
  paid: "Paid",
  packed: "Packed",
  shipped: "On its way",
  delivered: "Delivered",
  needs_refund: "Refund owed",
  refunded: "Refunded",
};

/** The way of every order that goes well, in this order. */
export const DELIVERY_STEPS = ["paid", "packed", "shipped", "delivered"] as const satisfies OrderStatus[];

export const isBought = (status: OrderStatus): boolean => (DELIVERY_STEPS as readonly OrderStatus[]).includes(status);

// Fixed locale and time zone, so the server and every browser write the same text.
const timeZone = "Africa/Addis_Ababa";
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone });
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone });

export const formatTime = (iso: string): string => time.format(new Date(iso));
export const formatDate = (iso: string): string => date.format(new Date(iso));
export const formatDateTime = (iso: string): string => `${formatDate(iso)}, ${formatTime(iso)}`;

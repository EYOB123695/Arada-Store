export interface Category {
  id: number;
  slug: string;
  name: string;
  productCount: number;
}

export interface Product {
  id: number;
  slug: string;
  name: string;
  description: string;
  /** Price in santim. 100 santim = 1 birr. */
  priceMinor: number;
  currency: "ETB";
  imageUrl: string;
  imageAlt: string;
  available: number;
  category: { slug: string; name: string };
}

export interface ProductPage {
  items: Product[];
  total: number;
  limit: number;
  offset: number;
  /** True when nothing matched the search itself and these are only spelled alike. */
  similar: boolean;
}

export interface User {
  id: number;
  email: string;
  name: string;
  role: "customer" | "admin";
}

export interface QuotedItem {
  productId: number;
  quantity: number;
  slug: string;
  name: string;
  imageUrl: string;
  unitPriceMinor: number;
  available: number;
  problem: null | "not_sold" | "not_enough";
}

export interface Quote {
  items: QuotedItem[];
  totalMinor: number;
}

export type OrderStatus = "pending_payment" | "payment_failed" | "expired" | "paid" | "packed" | "shipped" | "delivered" | "needs_refund" | "refunded";

export interface Order {
  id: string;
  number: number;
  status: OrderStatus;
  totalMinor: number;
  currency: "ETB";
  contact: { name: string; phone: string; subCity: string; addressLine: string };
  items: { productId: number; slug: string; name: string; imageUrl: string; unitPriceMinor: number; quantity: number }[];
  history: { status: OrderStatus; at: string }[];
  createdAt: string;
  /** Until when the stock is held for an unpaid order. */
  expiresAt: string | null;
  /** Comes a few seconds after the payment. Orders from before receipts existed have none. */
  receiptNumber: number | null;
}

export interface OrderSummary extends Pick<Order, "id" | "number" | "status" | "totalMinor" | "createdAt"> {
  items: { name: string; imageUrl: string; quantity: number }[];
}

export interface AdminOrder extends Omit<Order, "history"> {
  email: string;
  history: { status: OrderStatus; at: string; by: string | null; note: string | null }[];
  packing: "open" | "packed" | "cancelled" | null;
  payments: { id: string; reference: string; status: string; amountMinor: number; createdAt: string }[];
}

/** sold_out means every piece is paid for. While some are only on hold, the sale stays live. */
export type SalePhase = "upcoming" | "live" | "sold_out" | "over";

export interface Sale {
  id: string;
  product: { id: number; slug: string; name: string; imageUrl: string; imageAlt: string; priceMinor: number };
  priceMinor: number;
  quantity: number;
  perCustomer: number;
  startsAt: string;
  endsAt: string;
  phase: SalePhase;
  left: number;
  waiting: number;
}

/** Where a shopper stands in the queue of a sale. See backend/src/sales/waiting-room.ts. */
export interface SalePlace {
  sale: Sale;
  state: "none" | "waiting" | "admitted" | "elsewhere" | "missed" | "ordered";
  position?: number;
  admission?: string;
  secondsLeft?: number;
  orderId?: string;
  allowance?: number;
  askAgainSeconds?: number;
}

export interface AdminSale {
  id: string;
  product: string;
  phase: "upcoming" | "live" | "over";
  priceMinor: number;
  quantity: number;
  perCustomer: number;
  admitPerMinute: number;
  startsAt: string;
  endsAt: string;
  waiting: number;
  joined: number;
  held: number;
  paid: number;
}

export type OrderView = "to_pack" | "to_ship" | "on_the_way" | "refunds" | "all";

export interface AdminOrderPage {
  items: { id: string; number: number; status: OrderStatus; totalMinor: number; customer: string; subCity: string; pieces: number; createdAt: string }[];
  next: number | null;
  counts: Record<Exclude<OrderView, "all">, number>;
}

/** Order events that a worker tried too often. See backend/src/events/. */
export interface AdminEvents {
  dead: {
    id: number;
    consumer: string;
    status: OrderStatus;
    orderId: string;
    orderNumber: number;
    attempts: number;
    reason: string | null;
    createdAt: string;
  }[];
  counts: { waiting: number; dead: number };
}

export interface StockItem {
  id: number;
  slug: string;
  name: string;
  imageUrl: string;
  isActive: boolean;
  stock: number;
  reserved: number;
}

export type StockReason = "delivery" | "returned" | "damaged" | "counted";

export interface StockPage {
  items: StockItem[];
  changes: { id: string; product: string; change: number; stockAfter: number; reason: StockReason; by: string | null; createdAt: string }[];
}

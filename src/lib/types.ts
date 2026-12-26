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

export type OrderStatus = "pending_payment" | "payment_failed" | "expired" | "paid" | "needs_refund" | "refunded";

export interface Order {
  id: string;
  number: number;
  status: OrderStatus;
  totalMinor: number;
  currency: "ETB";
  contact: { name: string; phone: string; subCity: string; addressLine: string };
  items: { productId: number; slug: string; name: string; imageUrl: string; unitPriceMinor: number; quantity: number }[];
  createdAt: string;
  /** Until when the stock is held for an unpaid order. */
  expiresAt: string | null;
}

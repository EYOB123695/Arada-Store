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

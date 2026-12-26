import "server-only";
import { ApiRequestError, apiGet } from "@/lib/api";
import type { Category, Product, ProductPage } from "@/lib/types";

export interface ProductFilters {
  category?: string;
  search?: string;
  sort?: string;
  limit?: number;
  offset?: number;
}

/** Failures are thrown on purpose: a broken API must not look like an empty shop. */
export function getProducts(filters: ProductFilters = {}): Promise<ProductPage> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  // Searches have endless variations, so only the plain lists are worth keeping in the Next.js cache.
  const caching: RequestInit = filters.search ? { cache: "no-store" } : { next: { revalidate: 60 } };
  return apiGet<ProductPage>(`/products?${query}`, caching);
}

export async function getProduct(slug: string): Promise<Product | null> {
  try {
    return await apiGet<Product>(`/products/${encodeURIComponent(slug)}`, { next: { revalidate: 60 } });
  } catch (error) {
    // 400 means the text cannot be a product address at all.
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  }
}

export async function getCategories(): Promise<Category[]> {
  return (await apiGet<{ items: Category[] }>("/categories", { next: { revalidate: 300 } })).items;
}

import type { Db } from "../db/pool.js";

export interface RequestedItem {
  productId: number;
  quantity: number;
}

export interface PricedItem extends RequestedItem {
  slug: string;
  name: string;
  imageUrl: string;
  unitPriceMinor: number;
  available: number;
  problem: null | "not_sold" | "not_enough";
}

export interface Quote {
  items: PricedItem[];
  totalMinor: number;
}

/**
 * Prices a cart from the database. Prices sent by the browser are never used.
 * `salePriceMinor` is for an order of a flash sale, which has exactly one product.
 */
export async function priceItems(db: Db, requested: RequestedItem[], salePriceMinor?: number): Promise<Quote> {
  const { rows } = await db.query<Omit<PricedItem, "quantity" | "problem"> & { isActive: boolean }>(
    `SELECT id AS "productId", slug, name, image_url AS "imageUrl", price_minor AS "unitPriceMinor",
            stock - reserved AS available, is_active AS "isActive"
       FROM products WHERE id = ANY($1::int[])`,
    [requested.map(({ productId }) => productId)],
  );
  const products = new Map(rows.map((row) => [row.productId, row]));

  const items = requested.map(({ productId, quantity }): PricedItem => {
    const product = products.get(productId);
    if (!product?.isActive) {
      return { productId, quantity, slug: "", name: "", imageUrl: "", unitPriceMinor: 0, available: 0, problem: "not_sold" };
    }
    const { slug, name, imageUrl, available } = product;
    const unitPriceMinor = salePriceMinor ?? product.unitPriceMinor;
    return { productId, quantity, slug, name, imageUrl, unitPriceMinor, available, problem: available < quantity ? "not_enough" : null };
  });
  return { items, totalMinor: items.reduce((sum, item) => sum + item.unitPriceMinor * item.quantity, 0) };
}

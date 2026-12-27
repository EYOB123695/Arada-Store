import type { Pool } from "./pool.js";
import { withTransaction } from "./pool.js";
import { categories, products } from "./seed-data.js";

/** Safe to run many times: it refreshes the texts and prices, but never touches the stock of an existing product. */
export async function seed(pool: Pool): Promise<{ categories: number; products: number }> {
  await withTransaction(pool, async (tx) => {
    for (const [position, category] of categories.entries()) {
      await tx.query(
        `INSERT INTO categories (slug, name, position) VALUES ($1, $2, $3)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, position = EXCLUDED.position`,
        [category.slug, category.name, position],
      );
    }
    for (const product of products) {
      await tx.query(
        `INSERT INTO products (slug, name, description, price_minor, category_id, image_url, image_alt, stock)
         SELECT $1, $2, $3, $4, c.id, $6, $7, $8 FROM categories c WHERE c.slug = $5
         ON CONFLICT (slug) DO UPDATE
           SET name = EXCLUDED.name, description = EXCLUDED.description, price_minor = EXCLUDED.price_minor,
               category_id = EXCLUDED.category_id, image_url = EXCLUDED.image_url, image_alt = EXCLUDED.image_alt,
               updated_at = now()`,
        [
          product.slug,
          product.name,
          product.description,
          product.priceBirr * 100,
          product.category,
          `/products/${product.slug}.webp`,
          product.imageAlt,
          product.stock,
        ],
      );
    }
  });
  return { categories: categories.length, products: products.length };
}

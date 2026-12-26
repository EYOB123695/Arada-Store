import type { Db } from "../db/pool.js";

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
  priceMinor: number;
  currency: "ETB";
  imageUrl: string;
  imageAlt: string;
  available: number;
  category: { slug: string; name: string };
}

export interface ProductQuery {
  category?: string | undefined;
  search?: string | undefined;
  sort: "newest" | "price_asc" | "price_desc" | "name";
  limit: number;
  offset: number;
}

const PRODUCT_COLUMNS = `
  p.id, p.slug, p.name, p.description,
  p.price_minor AS "priceMinor", 'ETB' AS currency,
  p.image_url AS "imageUrl", p.image_alt AS "imageAlt",
  p.stock - p.reserved AS available,
  json_build_object('slug', c.slug, 'name', c.name) AS category`;

// Column names cannot be query parameters, so the caller's choice picks from this fixed list.
const ORDER_BY: Record<ProductQuery["sort"], string> = {
  newest: "p.created_at DESC, p.id DESC",
  price_asc: "p.price_minor ASC, p.id",
  price_desc: "p.price_minor DESC, p.id",
  name: "p.name ASC, p.id",
};

export async function listCategories(db: Db): Promise<Category[]> {
  const { rows } = await db.query<Category>(
    `SELECT c.id, c.slug, c.name, count(p.id) AS "productCount"
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id AND p.is_active
      GROUP BY c.id
      ORDER BY c.position, c.name`,
  );
  return rows;
}

export async function listProducts(db: Db, query: ProductQuery): Promise<{ items: Product[]; total: number }> {
  const values: unknown[] = [];
  const where = ["p.is_active"];
  if (query.category) {
    values.push(query.category);
    where.push(`c.slug = $${values.length}`);
  }
  if (query.search) {
    values.push(`%${escapeLike(query.search)}%`);
    where.push(`(p.name ILIKE $${values.length} OR p.description ILIKE $${values.length})`);
  }
  const from = `FROM products p JOIN categories c ON c.id = p.category_id WHERE ${where.join(" AND ")}`;

  const [items, count] = await Promise.all([
    db.query<Product>(
      `SELECT ${PRODUCT_COLUMNS} ${from}
        ORDER BY ${ORDER_BY[query.sort]}
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, query.limit, query.offset],
    ),
    db.query<{ total: number }>(`SELECT count(*) AS total ${from}`, values),
  ]);
  return { items: items.rows, total: count.rows[0]?.total ?? 0 };
}

export async function findProduct(db: Db, slug: string): Promise<Product | undefined> {
  const { rows } = await db.query<Product>(
    `SELECT ${PRODUCT_COLUMNS}
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.slug = $1 AND p.is_active`,
    [slug],
  );
  return rows[0];
}

/** Makes % and _ in the shopper's text match themselves instead of acting as wildcards. */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, "\\$&");
}

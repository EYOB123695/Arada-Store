import { withTransaction, type Db, type Pool } from "../db/pool.js";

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
  /** "best" is by how well it fits the search, or the newest when there is no search. */
  sort: "best" | "newest" | "price_asc" | "price_desc" | "name";
  limit: number;
  offset: number;
}

export interface ProductList {
  items: Product[];
  total: number;
  /** True when nothing matched the words themselves and these are only spelled alike. */
  similar: boolean;
}

/**
 * From 0 to 1. Lower finds more, but also things nobody meant. On our names, common typos score 0.55 or more
 * ("candel" for candle) and wrong guesses 0.40 or less. Some typos fall below, such as "nekclace" with 0.38.
 */
const SIMILAR_ENOUGH = "0.45";

const PRODUCT_COLUMNS = `
  p.id, p.slug, p.name, p.description,
  p.price_minor AS "priceMinor", 'ETB' AS currency,
  p.image_url AS "imageUrl", p.image_alt AS "imageAlt",
  p.stock - p.reserved AS available,
  json_build_object('slug', c.slug, 'name', c.name) AS category`;

// Column names cannot be query parameters, so the caller's choice picks from this fixed list.
const ORDER_BY: Record<Exclude<ProductQuery["sort"], "best">, string> = {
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

export async function listProducts(pool: Pool, query: ProductQuery): Promise<ProductList> {
  const words = wordsOf(query.search ?? "");
  if (query.search && words.length === 0) return { items: [], total: 0, similar: false };

  const filter = new Filter();
  filter.add("p.is_active");
  if (query.category) filter.add("p.category_id = (SELECT id FROM categories WHERE slug = ?)", query.category);
  if (words.length === 0) return { ...(await readPage(pool, query, filter, ORDER_BY.newest)), similar: false };

  // Every word must appear. ":*" also accepts the beginning of a word, so results show up while someone is still typing.
  const search = filter.copy();
  const tsquery = search.add("p.search_words @@ to_tsquery('english', ?)", words.map((word) => `${word}:*`).join(" & "));
  const exact = await readPage(pool, query, search, `ts_rank(p.search_words, to_tsquery('english', ${tsquery})) DESC, p.id`);
  if (exact.total > 0) return { ...exact, similar: false };

  // Nothing has these words, so look for names that are spelled almost the same. Very short words look like everything.
  const long = words.filter((word) => word.length > 2);
  if (long.length === 0) return { items: [], total: 0, similar: false };
  const similar = filter.copy();
  const places = long.map((word) => similar.add("? <% p.name", word));
  return withTransaction(pool, async (tx) => {
    await tx.query("SELECT set_config('pg_trgm.word_similarity_threshold', $1, true)", [SIMILAR_ENOUGH]);
    const byLikeness = `${places.map((place) => `word_similarity(${place}, p.name)`).join(" + ")} DESC, p.id`;
    return { ...(await readPage(tx, query, similar, byLikeness)), similar: true };
  });
}

/** Collects conditions together with their values. Text from visitors never becomes part of the SQL itself. */
class Filter {
  constructor(
    private readonly conditions: string[] = [],
    readonly values: unknown[] = [],
  ) {}

  /** Puts a placeholder where the `?` is and returns it, for use elsewhere in the query. */
  add(condition: string, value?: unknown): string {
    if (value === undefined) {
      this.conditions.push(condition);
      return "";
    }
    this.values.push(value);
    const place = `$${this.values.length}::text`;
    this.conditions.push(condition.replace("?", place));
    return place;
  }

  copy = () => new Filter([...this.conditions], [...this.values]);
  toString = () => this.conditions.join(" AND ");
}

async function readPage(db: Db, { sort, limit, offset }: ProductQuery, filter: Filter, bestFirst: string): Promise<{ items: Product[]; total: number }> {
  const order = sort === "best" ? bestFirst : ORDER_BY[sort];
  const from = `FROM products p WHERE ${filter.toString()}`;
  const items = await db.query<Product>(
    // First find the few rows of this page, then collect everything that is shown about them.
    `SELECT ${PRODUCT_COLUMNS}
       FROM (SELECT p.id, row_number() OVER (ORDER BY ${order}) AS place ${from} ORDER BY ${order}
              LIMIT $${filter.values.length + 1} OFFSET $${filter.values.length + 2}) page
       JOIN products p ON p.id = page.id JOIN categories c ON c.id = p.category_id
      ORDER BY page.place`,
    [...filter.values, limit, offset],
  );
  // A first page that is not full already tells the total.
  if (offset === 0 && items.rows.length < limit) return { items: items.rows, total: items.rows.length };
  const count = await db.query<{ total: number }>(`SELECT count(*) AS total ${from}`, filter.values);
  return { items: items.rows, total: count.rows[0]?.total ?? 0 };
}

/** Products that were bought in the same orders, the strongest link first. */
export async function listBoughtTogether(db: Db, slug: string, limit: number): Promise<Product[]> {
  const { rows } = await db.query<Product>(
    `SELECT ${PRODUCT_COLUMNS}
       FROM bought_together b JOIN products p ON p.id = b.other_id JOIN categories c ON c.id = p.category_id
      WHERE b.product_id = (SELECT id FROM products WHERE slug = $1) AND p.is_active AND p.stock > p.reserved
      ORDER BY b.place LIMIT $2`,
    [slug, limit],
  );
  return rows;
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

/** Letters and digits of any alphabet. All signs disappear, so none of them can have a meaning in a search. */
function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).slice(0, 8);
}

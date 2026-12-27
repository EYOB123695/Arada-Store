export const SORTS = { newest: "Newest", price_asc: "Lowest price", price_desc: "Highest price" } as const;
export type Sort = keyof typeof SORTS;

export interface ShopParams {
  search: string;
  category: string;
  sort: Sort;
  page: number;
}

type RawParams = Record<string, string | string[] | undefined>;

/** People can type anything into the address bar, so unknown values fall back to the defaults. */
export function parseShopParams(raw: RawParams): ShopParams {
  const text = (key: string) => (typeof raw[key] === "string" ? raw[key].trim() : "");
  const page = Number(text("page"));
  const category = text("category");
  return {
    search: text("search").slice(0, 100),
    category: /^[a-z0-9]+(-[a-z0-9]+)*$/.test(category) ? category.slice(0, 80) : "",
    sort: Object.hasOwn(SORTS, text("sort")) ? (text("sort") as Sort) : "newest",
    page: Number.isInteger(page) && page >= 1 && page <= 500 ? page : 1,
  };
}

export function buildShopUrl({ search, category, sort, page }: ShopParams): string {
  const query = new URLSearchParams();
  if (search) query.set("search", search);
  if (category) query.set("category", category);
  if (sort !== "newest") query.set("sort", sort);
  if (page > 1) query.set("page", String(page));
  return `/${query.size ? `?${query}` : ""}#products`;
}

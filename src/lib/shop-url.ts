export const SORTS = { best: "Best match", newest: "Newest", price_asc: "Lowest price", price_desc: "Highest price" } as const;
export type Sort = keyof typeof SORTS;

export interface ShopParams {
  search: string;
  category: string;
  sort: Sort;
  page: number;
}

/** The order that people expect when they did not choose one. It is left out of the address. */
const defaultSort = (search: string): Sort => (search ? "best" : "newest");

/** "Best match" only makes sense when there is something to match. */
export const sortsFor = (search: string): Sort[] => (Object.keys(SORTS) as Sort[]).filter((sort) => search || sort !== "best");

type RawParams = Record<string, string | string[] | undefined>;

/** People can type anything into the address bar, so unknown values fall back to the defaults. */
export function parseShopParams(raw: RawParams): ShopParams {
  const text = (key: string) => (typeof raw[key] === "string" ? raw[key].trim() : "");
  const page = Number(text("page"));
  const search = text("search").slice(0, 100);
  const sort = sortsFor(search).find((known) => known === text("sort"));
  const category = text("category");
  return {
    search,
    category: /^[a-z0-9]+(-[a-z0-9]+)*$/.test(category) ? category.slice(0, 80) : "",
    sort: sort ?? defaultSort(search),
    page: Number.isInteger(page) && page >= 1 && page <= 500 ? page : 1,
  };
}

export function buildShopUrl({ search, category, sort, page }: ShopParams): string {
  const query = new URLSearchParams();
  if (search) query.set("search", search);
  if (category) query.set("category", category);
  if (sort !== defaultSort(search)) query.set("sort", sort);
  if (page > 1) query.set("page", String(page));
  return `/${query.size ? `?${query}` : ""}#products`;
}

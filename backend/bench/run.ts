import { cpus, totalmem } from "node:os";
import { listBoughtTogether, listProducts, type ProductQuery } from "../src/catalogue/repository.js";
import { createPool, type Pool } from "../src/db/pool.js";

/**
 * Times the real functions of the API against a big database, one call at a time.
 * Usage: DATABASE_URL=postgres://…/arada_bench npx tsx bench/run.ts
 */
const url = process.env.DATABASE_URL ?? "";
if (!url.endsWith("_bench")) throw new Error("Refusing: the database name must end in _bench.");
const pool = createPool(url);

const { rows: found } = await pool.query<{ id: number; slug: string }>(
  "SELECT p.id, p.slug FROM order_items i JOIN products p ON p.id = i.product_id GROUP BY p.id ORDER BY count(*) DESC LIMIT 1",
);
const mostPopular = found[0]!;
await pool.query("REFRESH MATERIALIZED VIEW bought_together");

const page = { sort: "best", limit: 12, offset: 0 } as const;
const lists: [string, ProductQuery][] = [
  ["Front page, newest first", page],
  ["One category, lowest price first", { ...page, category: "home", sort: "price_asc" }],
  ["Search: leather backpack", { ...page, search: "leather backpack" }],
  ["Search: teapot harar", { ...page, search: "teapot harar" }],
  ["Search with many matches: cotton", { ...page, search: "cotton" }],
  ["Search with typos: lether bakpack", { ...page, search: "lether bakpack" }],
  ["Search without any match: xylophone", { ...page, search: "xylophone" }],
];

const cases: [string, () => Promise<number>][] = lists.map(([name, query]) => [name, async () => (await listProducts(pool, query)).total]);
cases.push(["Bought together, counted live, most popular product", () => boughtTogetherLive(pool)]);
cases.push(["Bought together, prepared by the job, same product", async () => (await listBoughtTogether(pool, mostPopular.slug, 4)).length]);

async function boughtTogetherLive(db: Pool): Promise<number> {
  const { rowCount } = await db.query(
    `SELECT other.product_id, count(*) FROM order_items mine
       JOIN order_items other ON other.order_id = mine.order_id AND other.product_id <> mine.product_id
       JOIN orders o ON o.id = mine.order_id AND o.status IN ('paid', 'packed', 'shipped', 'delivered')
      WHERE mine.product_id = $1
      GROUP BY 1 HAVING count(*) > 1 ORDER BY 2 DESC LIMIT 4`,
    [mostPopular.id],
  );
  return rowCount ?? 0;
}

const { rows } = await pool.query<{ version: string }>("SELECT current_setting('server_version') AS version");
console.log(`PostgreSQL ${rows[0]!.version}, Node ${process.version}, ${cpus().length} CPU cores, ${Math.round(totalmem() / 2 ** 30)} GB memory\n`);
console.log("| Case | Found | p50 ms | p95 ms |\n| --- | ---: | ---: | ---: |");
for (const [name, run] of cases) {
  // The first calls fill PostgreSQL's memory. They are not counted.
  for (let n = 0; n < 3; n++) await run();
  const times: number[] = [];
  let found = 0;
  const deadline = performance.now() + 5_000;
  while (times.length < 200 && performance.now() < deadline) {
    const start = performance.now();
    found = await run();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const at = (share: number) => times[Math.min(times.length - 1, Math.floor(times.length * share))]!.toFixed(1);
  console.log(`| ${name} | ${found} | ${at(0.5)} | ${at(0.95)} |`);
}
await pool.end();

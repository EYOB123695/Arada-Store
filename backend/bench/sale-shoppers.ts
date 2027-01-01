/**
 * Prepares a flash sale for load/flash-sale.js, and checks the result afterwards.
 *   npx tsx bench/sale-shoppers.ts prepare [shoppers] [pieces] [let in per minute]
 *   npx tsx bench/sale-shoppers.ts check
 * The shoppers and their sign-ins are written straight into the database. Signing up thousands of people
 * would mostly measure the password hash, which is slow on purpose.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createPool } from "../src/db/pool.js";

const url = process.env.DATABASE_URL ?? "postgres://arada:arada@localhost:5432/arada";
if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Only for a database on this computer.");
const file = new URL("../../load/.flash-sale.json", import.meta.url);
const pool = createPool(url);

async function prepare(shoppers: number, pieces: number, admitPerMinute: number) {
  const tokens = Array.from({ length: shoppers }, () => randomBytes(32).toString("base64url"));
  await pool.query(
    `WITH people AS (
       INSERT INTO users (email, name, password_hash) SELECT gen_random_uuid() || '@load.test', 'Load Test', 'none' FROM generate_series(1, $1) RETURNING id
     )
     INSERT INTO sessions (user_id, token_hash, expires_at)
     SELECT p.id, t.hash, now() + interval '1 day'
       FROM (SELECT id, row_number() OVER () AS n FROM people) p
       JOIN unnest($2::bytea[]) WITH ORDINALITY AS t (hash, n) USING (n)`,
    [shoppers, tokens.map((token) => createHash("sha256").update(token).digest())],
  );
  await pool.query("UPDATE flash_sales SET ended_at = now() WHERE ended_at IS NULL");
  // The shelf holds exactly the pieces of the sale, so one piece too many would show in two places.
  const { rows } = await pool.query<{ id: number }>("UPDATE products SET stock = reserved + $1 WHERE slug = 'plain-white-mug' RETURNING id", [pieces]);
  const id = randomUUID();
  await pool.query(
    `INSERT INTO flash_sales (id, product_id, price_minor, quantity, per_customer, admit_per_minute, starts_at, ends_at, next_admission_at)
     VALUES ($1, $2, 9900, $3, 1, $4, now(), now() + interval '1 hour', now())`,
    [id, rows[0]!.id, pieces, admitPerMinute],
  );
  await writeFile(file, JSON.stringify({ id, priceMinor: 9900, pieces, tokens }));
  console.log(`Sale ${id}: ${pieces} pieces for ${shoppers} shoppers, ${admitPerMinute} let in per minute.`);
}

async function check() {
  const { id } = JSON.parse(await readFile(file, "utf8")) as { id: string };
  const { rows } = await pool.query(
    `SELECT s.quantity AS pieces, s.taken, p.stock AS "left on the shelf", p.reserved AS "still on hold",
            (SELECT count(*) FROM orders WHERE sale_id = s.id AND stock_state = 'sold') AS "paid orders",
            (SELECT count(*) FROM orders WHERE sale_id = s.id AND status = 'payment_failed') AS "payments cancelled",
            (SELECT coalesce(max(n), 0) FROM (SELECT count(*) AS n FROM orders WHERE sale_id = s.id AND stock_state = 'sold' GROUP BY user_id) o) AS "most per customer",
            (SELECT count(*) FROM sale_tickets WHERE sale_id = s.id) AS "shoppers in the queue",
            s.last_place AS "last place", s.admitted_through AS "let in",
            (SELECT max(t.place) FROM sale_tickets t JOIN orders o ON o.id = t.order_id WHERE t.sale_id = s.id) AS "last place that ordered",
            (SELECT round(extract(epoch FROM max(joined_at) - min(joined_at))::numeric, 1)::float FROM sale_tickets WHERE sale_id = s.id) AS "seconds until all had joined"
       FROM flash_sales s JOIN products p ON p.id = s.product_id WHERE s.id = $1`,
    [id],
  );
  console.table(rows[0]);
}

const [command, ...numbers] = process.argv.slice(2);
const [shoppers = 3000, pieces = 50, admitPerMinute = 600] = numbers.map(Number);
try {
  if (command === "prepare") await prepare(shoppers, pieces, admitPerMinute);
  else if (command === "check") await check();
  else throw new Error("Say prepare or check.");
} finally {
  await pool.end();
}

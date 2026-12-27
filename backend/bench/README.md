# Measurements

**Setup:** one cloud machine with 4 CPU cores and 16 GB memory. PostgreSQL 16.16 with its default settings, Redis 7 and Node 22 all ran on it, so there was no network delay and they shared the CPU. The data is made up (`data.sql`): 100,000 products, 200,000 paid orders, 500,000 order lines. Other machines and real data will give other numbers. The comparison is what counts.

## Database: before and after

`run.ts` calls the functions of the API directly, one call after the other: up to 200 calls each, at most 5 seconds. "Before" is `ILIKE '%text%'` without any search index.

| Case | Found before | Found after | p50 before | p50 after | p95 before | p95 after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Front page, newest first | 100,029 | 100,029 | 56.8 ms | 14.9 ms | 60.7 ms | 18.4 ms |
| One category, lowest price first | 16,704 | 16,704 | 18.9 ms | 6.2 ms | 21.4 ms | 8.4 ms |
| Search: leather backpack | 341 | 342 | 116.9 ms | 5.8 ms | 131.3 ms | 7.1 ms |
| Search: teapot harar | 0 | 518 | 109.8 ms | 6.5 ms | 114.3 ms | 8.4 ms |
| Search with many matches: cotton | 8,260 | 8,260 | 107.1 ms | 13.9 ms | 122.2 ms | 15.2 ms |
| Search with typos: lether bakpack | 0 | 341 | 112.7 ms | 16.5 ms | 149.3 ms | 21.1 ms |
| Search without any match: xylophone | 0 | 0 | 102.7 ms | 2.3 ms | 149.2 ms | 3.4 ms |
| Bought together, most popular product | 4 | 4 | 49.2 ms | 0.8 ms | 62.1 ms | 1.1 ms |

- "Before" found nothing for "teapot harar", because it looked for that exact piece of text.
- Bought together "before" counts the pairs for each visitor. "After" reads what the job prepared. One refresh by the job took 1.7 seconds.
- What is left on the front page is mostly counting all products for the page numbers.
- The new indexes are not free: they need disk space, and adding or renaming a product takes a little longer. Selling does not touch them, because no index contains the stock.

## API over HTTP: with and without Redis

`cache.ts` starts the API and sends searches from 20 visitors at the same time for 8 seconds. They use 10 different searches. The visitors and the API share one process.

| Setup | Requests per second | p50 | p95 | Failed |
| --- | ---: | ---: | ---: | ---: |
| No cache | 268 | 71.7 ms | 114.4 ms | 0 |
| With Redis | 3,427 | 4.9 ms | 9.9 ms | 0 |
| Redis is down | 964 | 18.8 ms | 35.0 ms | 0 |

"Redis is down" is faster than "no cache", because equal questions at the same moment still share one database query. With only 10 different searches that happens often. Real visitors search for more different things, so both gains will be smaller.

## Do it again

```bash
createdb arada_bench
export DATABASE_URL=postgres://arada:arada@localhost:5432/arada_bench
npm run db:setup
psql "$DATABASE_URL" -f bench/data.sql -c "VACUUM ANALYZE"
npx tsx bench/run.ts
npx tsx bench/cache.ts
```

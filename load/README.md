# Load test

`shop.js` plays shoppers with [k6](https://k6.io). Most of them look around: front page, search, product, with pauses of 1 to 3 seconds. One for every ten also buys: new account, order, payment (practice service), and a check that the order became paid.

## Results

**Setup:** one cloud machine with 4 CPU cores and 16 GB memory. Everything ran on it in Docker at the same time: one web container, one API container, PostgreSQL 16, Redis 7, Prometheus, Grafana, and k6 itself. The shop had its 29 demo products. Each run took 55 seconds. A real network would add delay, and separate servers would leave more power for the shop.

| | 100 looking + 10 buying | 300 looking + 30 buying |
| --- | ---: | ---: |
| Requests | 3,057 (50 per second) | 6,474 (105 per second) |
| Failed | 0 | 0 |
| Orders paid | 111 | 309 |
| Sold out, answered correctly | 1 | 85 |
| API: half / 95% faster than | 15 / 30 ms | 14 / 35 ms |
| Pages: half / 95% faster than | 31 / 105 ms | 1,010 / 2,330 ms |
| Goals reached (API 95% < 500 ms, pages 95% < 1,500 ms) | yes | **no, pages are too slow** |

**What this shows**
- The limit is the web app, not the API or the database. In the middle of the large run, the web container used about 118% of one CPU core, the API 35% and PostgreSQL 13%.
- Next.js builds each page in one process, which can use little more than one core. The next step is more web containers. The AWS setup does this by itself when they are busy. **That more containers solve it was not measured.**
- Nothing was sold twice. After an earlier run and the large run, 421 pieces sold and 852 left made exactly the 1,273 at the start, and every order was paid. (k6 itself saw 420 of these. One shopper was probably stopped by the end of a run before the last check.)

## Do it again

Only against your own system. It creates accounts and orders.

```bash
docker compose --profile web --profile monitoring up --build --detach
```
```bash
docker run --rm --network host -v "$PWD/load:/load" -e SHOPPERS=100 grafana/k6 run /load/shop.js
```

Watch it live at http://localhost:3001. On a Mac or on Windows, `--network host` needs Docker Desktop with host networking turned on.

## Flash sale

`flash-sale.js` plays a sale of 50 pieces. Every shopper joins once, asks for their position when the server says so, and orders when it is their turn. One in five cancels the payment, so their piece must go to the next person.

**Setup:** one cloud machine with 4 CPU cores (Intel Xeon, 2.3 GHz) and 16 GB memory. One API process with 10 database connections, PostgreSQL 16 with its normal safe settings, **no Redis**, the practice payment service and k6 all ran on it at the same time, without Docker. 600 shoppers were let in per minute. The shoppers were already signed in. Only the API was tested, not the web pages.

| | 3,000 shoppers in 10 s | 5,000 in 2 s | 5,000 in 2 s, again |
| --- | ---: | ---: | ---: |
| Pieces sold and paid, of 50 | 50 | 50 | 50 |
| Most pieces for one customer (limit 1) | 1 | 1 | 1 |
| Payments cancelled, piece went to the next | 9 | 8 | 12 |
| Let in / last place that ordered | 59 / 59 | 58 / 58 | 62 / 62 |
| Requests | 7,227 | 10,918 | 11,820 |
| Failed | 0 | 0 | 0 |
| Join: half / 95% faster than | 6 / 16 ms | 529 / 1,270 ms | 398 / 707 ms |
| Ask for the position: half / 95% | 1.5 / 2.6 ms | 1.2 / 2.5 ms | 1.0 / 2.0 ms |
| Order: half / 95% | 7 / 13 ms | 11 / 55 ms | 7 / 58 ms |
| Goals reached (95% < 500 ms, all pieces paid) | yes | **no, joining is too slow** | **no, joining is too slow** |

**What this shows**
- Nothing was sold twice, and only the front of the queue was ever let in: with 62 turns given out, exactly places 1 to 62 had a turn.
- **What gets slow is joining.** When 5,000 people click within 2 seconds, it takes 3.8 to 4.8 seconds until all have a place. Nobody gets an error, they wait longer for the answer. Waiting itself is cheap.
- **Saving joins together matters.** With the same 5,000 shoppers and one transaction per join, 95% of the joins took up to 9,720 ms instead of 707 to 1,270 ms, and it took 12.5 seconds until everyone had a place.
- **10,000 shoppers were not measured.** k6 alone needs more than 1 GB for every 1,000 shoppers, and the system stopped it for lack of memory.
- The live shop has a much smaller computer and a database that is further away, so these numbers do not hold there.

Prepare the sale, run it, and check the result in the database. The API needs to run with `COOKIE_SECURE=false`, as in the example settings. This changes the stock of the plain white mug.

```bash
cd backend && npx tsx bench/sale-shoppers.ts prepare 3000 50 600
```
```bash
docker run --rm --network host -v "$PWD/load:/load" -e ARRIVE=10 grafana/k6 run /load/flash-sale.js
```
```bash
cd backend && npx tsx bench/sale-shoppers.ts check
```

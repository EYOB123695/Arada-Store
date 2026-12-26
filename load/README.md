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

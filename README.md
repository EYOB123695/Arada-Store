# Arada Store

An online shop for Addis Ababa: coffee, leather, clothing and home goods, priced in birr.

| Part | Built with | Folder |
| --- | --- | --- |
| Shop | Next.js 16, React 19, Tailwind CSS 4 | `src/` |
| API | Express 5, TypeScript, zod | `backend/` |
| Database | PostgreSQL 16, plain SQL migrations | `backend/migrations/` |

The browser talks to Next.js. Next.js talks to the API. Only the API talks to the database.

## Run it on your computer

You need Node.js 22 and Docker.

1. Start the database and the API. This also creates the tables and adds the products.

   ```bash
   docker compose up --build -d
   ```

2. Start the shop.

   ```bash
   cp .env.example .env.local
   npm install
   npm run dev
   ```

3. Open http://localhost:3000.

### Work on the API without rebuilding a container

```bash
docker compose up -d db
cd backend
cp .env.example .env
npm install
npm run db:setup
npm run dev
```

In a second terminal, start the practice payment page. It copies Chapa's documented API, and no money moves:

```bash
npm run dev:payments
```

If port 5432 or 4000 is taken, set `DB_PORT` or `API_PORT` before `docker compose up`, and change the `.env` files to match.

## Checks

| Command | In `/` | In `/backend` |
| --- | --- | --- |
| `npm run lint` | yes | yes |
| `npm run typecheck` | yes | yes |
| `npm run build` | yes | yes |
| `npm run test:e2e` | yes, needs PostgreSQL and a build of both apps | |
| `npm test` | | yes, needs PostgreSQL (the `db` service has a test database) |

## Design

The look comes from the Arada quarter in Addis Ababa: a painted shop sign, and product photos as shop windows.

- **Colours** are named after things in the city and live in `src/app/globals.css`: eucalyptus green, adey (Meskel daisy) yellow, berbere red for warnings, basalt for text.
- **Type** is Archivo. Headings use its wide setting, like sign lettering. The sign uses Noto Sans Ethiopic. Other Amharic text uses the phone or computer font.
- Both light and dark mode are checked by the browser tests with an accessibility scanner.

## Accounts

- Passwords are hashed with Argon2id. Sessions are random tokens in an httpOnly cookie; the database keeps only their SHA-256.
- To get an admin, register in the shop and then run this in `backend/`:

  ```bash
  npm run user:role -- you@example.com admin
  ```

## Stock

- `stock` is what we own, `reserved` is what unpaid orders hold. A shopper sees `stock - reserved`.
- An order holds its pieces for 30 minutes (`HOLD_MINUTES`). A job in the API then gives them back.
- `backend/test/stock.test.ts` lets 100 buyers race for the last piece on a real PostgreSQL. Exactly one wins.

## Payments

- The API sets the price. The browser only sends product numbers and quantities.
- An order moves only along the steps listed in `backend/src/orders/state.ts`. Every change of status goes through that file, and it moves the stock too.
- Chapa tells us about payments at `POST /api/payments/chapa/webhook`. We check the signature, then ask Chapa's own API for the amount, currency and reference before we believe it.
- If a message never comes, a job asks Chapa about open payments after 1, 2, 4… minutes, for a day.
- Money that cannot buy the goods any more (too late, paid twice, wrong amount) is marked `refund_due`. **Sending it back is manual:** do it in the Chapa dashboard.
- Local setups use a practice payment page (`backend/src/dev/fake-chapa.ts`).
- For real payments, set `CHAPA_BASE_URL=https://api.chapa.co/v1`, `CHAPA_SECRET_KEY` and `CHAPA_WEBHOOK_SECRET` for the API, and set the webhook address and secret hash in the Chapa dashboard. **The real Chapa service has not been tried yet.**

## Flash sales

A sale offers a few pieces of one product at a lower price for a limited time. Shoppers wait in a queue and are let in a few at a time. Try it: create a sale at `/admin/sales`, then open it in two browsers with two accounts.

**How it works**
1. **Joining** gives a shopper the next place: 1, 2, 3… One row per shopper and sale means that joining twice keeps the first place. Places come from a counter in the row of the sale, which only one transaction at a time can raise. So everyone who joins while a transaction is running is saved together in the next one.
2. **Waiting.** The sale remembers up to which place people were let in. A position is one subtraction, not a count over thousands of rows. The server tells each browser when to ask again: 2 seconds at the front, up to 15 further back.
3. **The turn.** People are let in by place, at the speed the admin chose, and never more than there are pieces left. A turn lasts 3 minutes. If someone does not order, or orders and does not pay, the piece goes to the next person.
4. **The admission** is a signed text. The signature covers the sale, the shopper, the place, the end time and the sign-in, so an invented or copied one is refused before the order code starts. Only the database knows whether it was used: the order and the mark "used" are saved in one transaction.
5. **The order** goes through the same code as every other order, with the same idempotency key and the same stock holds. `stock/stock.ts` also counts the pieces of the sale and the limit per customer, each time pieces are held. A database rule (`taken <= quantity`) is the last line of defence.

**Decisions and their price**
- **PostgreSQL only, no Redis.** The live shop has none, and one source of truth cannot disagree with itself. All shoppers of one API share one look at the sale per second, kept in memory. So a position can be a second old, and letting people in happens at most once a second per API.
- **No job and no timer.** The queue moves when a waiting shopper asks. Without a sale, or without shoppers, it costs nothing and lets the free API and database sleep.
- **Asking again instead of an open connection.** It works through Vercel and survives a restart. A shopper learns about their turn a few seconds late.
- **First come, first served,** in the order in which the API receives the requests. Nobody can join before the start. Fast fingers and fast networks have an advantage; a draw would be the alternative.
- **Someone who closes the page** still gets a turn, which then runs out after 3 minutes. Skipping them would need a write for every question.
- **One place per account.** Someone with many accounts gets many places. Only the limit on new accounts per address slows that down.
- **Pieces are not taken off the shelf for the sale.** Normal orders can buy the same product at the normal price, and then the sale has fewer pieces. Nothing is sold twice, but the sale may end early.
- **The time** counts when the order is placed. An order that holds its pieces can still be paid after the end.

`backend/test/sales.test.ts` covers overselling, fairness, joining twice, forged, late and reused admissions, the limit per customer and the times. Load test with up to 5,000 shoppers: [`load/README.md`](load/README.md#flash-sale).

## Orders and the team pages

- After payment an order goes from packed to shipped to delivered. `order_events` keeps every step, with the time and the person.
- Customers follow their orders at `/orders`. The team works at `/admin/orders`, `/admin/stock`, `/admin/sales` and `/admin/events`.
- To make an account an admin: `cd backend && npm run user:role -- you@example.com admin`
- The API checks the admin role on every request. The pages only hide what would not work anyway.
- Putting goods back after a refund is manual: add them on the stock page with the reason "Came back from a customer".

## Order events

When an order is paid, packed or refunded, other parts of the shop must react. Two do today: one writes the receipt (its number is on the order page), one keeps the packing task right. No e-mail is sent. Try it: pay an order, wait a few seconds and load its page again.

**How it works**
1. **The outbox.** `orders/state.ts` writes each step into `order_events`. In the same transaction it writes one row in `event_deliveries` for each consumer that wants this step. So the order and the work are saved together, or neither is.
2. **Workers** take the rows that are due. `SKIP LOCKED` gives each worker different rows. A taken row is hidden for 60 seconds. If the worker dies, the time passes and another worker takes the row.
3. **Failures** come back after about 5, 10, 20… seconds. After 8 tries the row is dead and waits for a person. The team sees it at `/admin/events` and can start it again.
4. **Consumers are safe to repeat.** An event is delivered *at least* once, so it can come twice. A receipt and a packing task have the order as their primary key. The packing task is worked out from the whole history of the order, so late events and events in the wrong order do no harm.

**Decisions and their price**
- **PostgreSQL is the queue.** No new service and no cost. The price is a query every 5 seconds and more writes in the same database.
- **No extra load when the shop sleeps.** The worker is one of the jobs in the API. These already ask the database every 15 seconds while the API is awake, and they stop when it sleeps. Work that is left over waits until the API wakes up.
- **A receipt comes up to 5 seconds late,** because the worker looks on a timer. `LISTEN/NOTIFY` would be faster, but needs its own open connection.
- **Work first, confirmation second.** One transaction for both would be simpler here, but no queue outside the database can do that. The workers only know the interface `EventQueue` in `backend/src/events/queue.ts`. AWS SQS works the same way, so it could replace the PostgreSQL version. That version does not exist yet.
- **Each consumer has its own row.** A broken receipt does not stop the packing task, and a retry repeats only what failed.
- **Only new steps count.** Orders from before this change get no receipt. Numbers of receipts can have gaps.

To start one more worker in its own process: `cd backend && npm run worker`.

**Tested by killing workers** (`backend/test/events.test.ts`): three worker processes handle 150 paid orders and are killed 20 times with `SIGKILL` in the middle of an event. In three runs, 451 events were interrupted and repeated. No receipt or packing task was missing, and none was there twice.

## Search, cache and suggestions

- Search uses PostgreSQL full-text search. It knows word forms ("mugs") and beginnings of words ("backp"). If nothing matches, a second search looks for names that are spelled almost the same ("hony").
- Lists and searches are kept in Redis for 60 seconds. When the team changes stock, all kept lists count as old at once. Sales do not clear them, so a list can show stock that is up to a minute old (two minutes for plain lists, because Next.js keeps those for a minute too). The cart and the checkout always ask the database.
- Without Redis (`REDIS_URL` empty, or Redis is down) the shop works the same, only slower.
- "Often bought together" is counted from paid orders of the last year. A job refreshes it every 10 minutes. Until a product has such orders, its page shows the same category instead.
- Measurements, and how to repeat them: [`backend/bench/README.md`](backend/bench/README.md).

## Free hosting

- The live shop runs on Vercel, with the API on Render and the database on Neon, all on free plans. Render puts the API to sleep after about 15 quiet minutes, and waking it can take a minute.
- Pages wait up to 70 seconds for the API (`src/lib/api.ts`). Visitors who are not signed in do not wait on pages that need an account: they go straight to the sign-in page.
- Do not keep the API awake with a regular ping. Its jobs ask the database every 15 seconds, so Neon could never pause and its free hours would run out.

## Logs, metrics and the dashboard

- The API writes one line of JSON per request, with an id (`X-Request-Id`). The browser gets the same id, so a problem can be found in the logs. Bodies, e-mail addresses and search texts are never logged.
- Numbers for Prometheus are on their own port (`METRICS_PORT`), which must stay closed to the internet.
- The dashboard and nine alerts are in `monitoring/`. Start them, then open http://localhost:3001:

```bash
docker compose --profile monitoring up
```

- To run the web app in a container too, add `--profile web`.
- Load test and results: [`load/README.md`](load/README.md). AWS setup and costs: [`infra/README.md`](infra/README.md).

## API

| Address | What it returns |
| --- | --- |
| `GET /api/products?category=&search=&sort=&limit=&offset=` | A page of products and the total |
| `GET /api/products/:slug` | One product |
| `GET /api/products/:slug/bought-together` | Up to 4 products from the same orders |
| `GET /api/categories` | Categories with product counts |
| `POST /api/auth/register`, `/login`, `/logout` | Change who is signed in |
| `GET /api/auth/session` | The current user or `null`; renews the cookie when due |
| `GET /api/auth/me` | The current user, or 401 |
| `POST /api/cart/quote` | Today's prices and stock problems for a cart |
| `POST /api/orders` | Creates an order. Needs an `Idempotency-Key` header |
| `GET /api/orders?before=&limit=` | Your own orders, the newest first |
| `GET /api/orders/:id` | One of your own orders |
| `POST /api/orders/:id/payment` | The address of the payment page |
| `POST /api/orders/:id/payment/check` | Asks Chapa again and returns the order |
| `GET /api/sales`, `GET /api/sales/:id` | Flash sales that run now or start soon |
| `POST /api/sales/:id/place` | Joins the queue, or returns the place you already have |
| `GET /api/sales/:id/place` | Your position, or your admission when it is your turn |
| `POST /api/sales/:id/orders` | Orders with an admission. Needs an `Idempotency-Key` header |
| `POST /api/payments/chapa/webhook` | For Chapa only. Needs a valid `x-chapa-signature` |
| `GET /api/admin/orders?view=&number=&after=` | Admin: orders to pack, to send, on the way, to refund, or all |
| `GET /api/admin/orders/:id` | Admin: one order with its history and payments |
| `POST /api/admin/orders/:id/status` | Admin: `packed`, `shipped` or `delivered` |
| `POST /api/admin/payments/:id/refunded` | Admin: notes that the money was sent back |
| `GET /api/admin/stock`, `POST /api/admin/stock/:id` | Admin: read the stock, add or remove pieces |
| `GET /api/admin/sales`, `POST /api/admin/sales`, `POST /api/admin/sales/:id/end` | Admin: list, create and end flash sales |
| `GET /api/admin/events`, `POST /api/admin/events/:id/retry` | Admin: order events that failed too often, try one again |
| `GET /api/health` | 200 when the database answers, 503 when it does not |
| `GET /api/health/live` | 200 while the process runs |

Prices are whole numbers in santim (100 santim = 1 birr). Every error looks like this:

```json
{ "error": { "code": "validation_failed", "message": "Some fields are not valid.", "details": [{ "field": "limit", "message": "..." }] } }
```

Photo sources are listed in `public/products/CREDITS.md`.

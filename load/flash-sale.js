// A flash sale with k6: thousands of shoppers want one of 50 pieces.
// Only for a system of your own. Prepare it first: see load/README.md.
import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";
import { SharedArray } from "k6/data";

const API = __ENV.API_URL || "http://localhost:4000";
const ORIGIN = __ENV.WEB_ORIGIN || "http://localhost:3000";
/** Everyone arrives within this many seconds after the start. */
const ARRIVE = Number(__ENV.ARRIVE || 10);
const [sale] = new SharedArray("sale", () => [JSON.parse(open("./.flash-sale.json"))]);
const tokens = new SharedArray("tokens", () => JSON.parse(open("./.flash-sale.json")).tokens);

const paid = new Counter("sale_paid");
const cancelled = new Counter("sale_cancelled");
const soldOut = new Counter("sale_sold_out");
const polls = new Counter("sale_polls");
const untilTurn = new Trend("sale_wait_for_turn", true);

export const options = {
  scenarios: { sale: { executor: "per-vu-iterations", vus: tokens.length, iterations: 1, maxDuration: "4m" } },
  // The test itself fails when the shop does not keep these promises.
  thresholds: {
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
    sale_paid: [`count==${sale.pieces}`],
    "http_req_duration{name:join}": ["p(95)<500"],
    "http_req_duration{name:ask}": ["p(95)<500"],
    "http_req_duration{name:order}": ["p(95)<500"],
  },
  summaryTrendStats: ["med", "p(95)", "p(99)", "max"],
};

export default function shopper() {
  const headers = { Origin: ORIGIN, "Content-Type": "application/json", Cookie: `arada_session=${tokens[__VU - 1]}` };
  const url = `${API}/api/sales/${sale.id}`;
  const post = (path, body, name, expected, more = {}) =>
    http.post(path, JSON.stringify(body), { headers: { ...headers, ...more }, tags: { name }, responseCallback: http.expectedStatuses(...expected) });

  sleep(Math.random() * ARRIVE);
  const start = Date.now();
  const joined = post(`${url}/place`, {}, "join", [200, 409]);
  // Someone who comes after the last piece is paid gets a clear "sold out", which is a correct answer.
  if (joined.status === 409) return void (check(joined, { "told that it is sold out": (r) => r.json("error.code") === "sale_sold_out" }) && soldOut.add(1));
  if (!check(joined, { "got a place": ({ status }) => status === 200 })) return;

  let place = joined.json();
  while (place.state === "waiting") {
    if (place.sale.phase !== "live") return void soldOut.add(1);
    // The same rule as the page: the server says when, plus or minus 20%.
    sleep(place.askAgainSeconds * (0.8 + Math.random() * 0.4));
    const answer = http.get(`${url}/place`, { headers, tags: { name: "ask" } });
    polls.add(1);
    if (check(answer, { "got an answer": ({ status }) => status === 200 })) place = answer.json();
  }
  if (!check(place, { "has a turn": ({ state }) => state === "admitted" })) return;
  untilTurn.add(Date.now() - start);

  // Filling in the address.
  sleep(1 + Math.random() * 4);
  const order = post(
    `${url}/orders`,
    {
      quantity: 1,
      contact: { name: "Load Test", phone: "0911234567", subCity: "Arada", addressLine: "Piassa, near the cinema" },
      expectedTotalMinor: sale.priceMinor,
      admission: place.admission,
    },
    "order",
    [201],
    { "Idempotency-Key": `sale-${sale.id.slice(0, 8)}-${__VU}` },
  );
  // There is a piece for everyone who has a turn, so even "sold out" would be wrong here.
  if (!check(order, { "order created": ({ status }) => status === 201 })) return;
  const payment = post(`${API}/api/orders/${order.json("id")}/payment`, {}, "open payment", [200]);
  if (!check(payment, { "payment page ready": ({ status }) => status === 200 })) return;
  // One in five changes their mind. That piece must go to the next person in the queue.
  const buys = Math.random() >= 0.2;
  http.post(payment.json("checkoutUrl"), { result: buys ? "success" : "failed" }, { redirects: 0, tags: { name: "practice payment" } });
  // The message about the payment comes separately, so look a few times.
  const expected = buys ? "paid" : "payment_failed";
  let status = "";
  for (let i = 0; i < 5 && status !== expected; i++) {
    sleep(1);
    status = http.get(`${API}/api/orders/${order.json("id")}`, { headers, tags: { name: "read order" } }).json("status");
  }
  if (!check(status, { "payment arrived": (value) => value === expected })) return;
  (buys ? paid : cancelled).add(1);
}

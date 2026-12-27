// A load test with k6. It plays shoppers who look around, search, and sometimes buy.
// Only for a system of your own. It creates accounts and orders.
import http from "k6/http";
import { check, group, sleep } from "k6";
import { Counter } from "k6/metrics";

const API = __ENV.API_URL || "http://localhost:4000";
const WEB = __ENV.WEB_URL || "http://localhost:3000";
const ORIGIN = __ENV.WEB_ORIGIN || "http://localhost:3000";
const PEAK = Number(__ENV.SHOPPERS || 100);

const paidOrders = new Counter("orders_paid");
const soldOut = new Counter("orders_sold_out");

export const options = {
  scenarios: {
    browse: {
      executor: "ramping-vus",
      exec: "browse",
      stages: [
        { duration: "10s", target: PEAK },
        { duration: "40s", target: PEAK },
        { duration: "5s", target: 0 },
      ],
    },
    buy: { executor: "constant-vus", exec: "buy", vus: Math.ceil(PEAK / 10), duration: "55s" },
  },
  // The test itself fails when the shop does not keep these promises.
  thresholds: {
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
    "http_req_duration{kind:api}": ["p(95)<500"],
    "http_req_duration{kind:page}": ["p(95)<1500"],
  },
  summaryTrendStats: ["med", "p(95)", "p(99)", "max"],
};

const WORDS = ["honey", "leather", "mug", "hony", "coffee", "backp", "vase", "lamp", "necklace", "cushion"];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
// People stop to read. Without pauses, 100 shoppers would behave like thousands.
const read = () => sleep(1 + Math.random() * 2);

export function setup() {
  return http.get(`${API}/api/products?limit=100`).json("items").map(({ id, slug, priceMinor }) => ({ id, slug, priceMinor }));
}

export function browse(products) {
  const pages = ["/", `/?search=${pick(WORDS)}`, `/products/${pick(products).slug}`];
  for (const path of pages) {
    const response = http.get(WEB + path, { tags: { kind: "page", name: path.replace(/=.*/, "=…").replace(/ts\/.*/, "ts/…") } });
    check(response, { "page opens": ({ status }) => status === 200 });
    read();
  }
}

/** A whole purchase: new account, order, payment page, pay, and see that it is paid. */
export function buy(products) {
  const address = `10.${__VU % 250}.${__ITER % 250}.${Math.floor(Math.random() * 250)}`;
  const headers = { Origin: ORIGIN, "Content-Type": "application/json", "X-Forwarded-For": address };
  const post = (path, body, name, more = {}, expected = http.expectedStatuses({ min: 200, max: 399 })) =>
    http.post(API + path, JSON.stringify(body), { headers: { ...headers, ...more }, tags: { kind: "api", name }, responseCallback: expected });

  group("buy", () => {
    const account = post("/api/auth/register", { name: "Load Test", email: `load-${__VU}-${__ITER}-${Date.now()}@example.com`, password: "three blue buses" }, "register");
    if (!check(account, { "account created": ({ status }) => status === 201 })) return;
    read();
    const product = pick(products);
    const order = post(
      "/api/orders",
      {
        items: [{ productId: product.id, quantity: 1 }],
        contact: { name: "Load Test", phone: "0911234567", subCity: "Arada", addressLine: "Piassa, near the cinema" },
        expectedTotalMinor: product.priceMinor,
      },
      "order",
      { "Idempotency-Key": `load-${__VU}-${__ITER}-${Date.now()}` },
      // Sold out is a correct answer, not a failure.
      http.expectedStatuses(201, 409),
    );
    if (order.status === 409) return void soldOut.add(1);
    if (!check(order, { "order created": ({ status }) => status === 201 })) return;
    const payment = post(`/api/orders/${order.json("id")}/payment`, {}, "open payment");
    if (!check(payment, { "payment page ready": ({ status }) => status === 200 })) return;
    read();
    // The practice payment page. It then tells the shop with a signed message.
    http.post(payment.json("checkoutUrl"), { result: "success" }, { redirects: 0, tags: { kind: "chapa", name: "practice payment" } });
    sleep(1);
    const after = http.get(`${API}/api/orders/${order.json("id")}`, { headers, tags: { kind: "api", name: "read order" } });
    if (check(after, { "order is paid": (response) => response.json("status") === "paid" })) paidOrders.add(1);
  });
}

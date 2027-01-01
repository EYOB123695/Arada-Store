import { createServer, type Server } from "node:http";
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client";
import type { Pool } from "../db/pool.js";
import { log } from "./log.js";

export const registry = new Registry();

export const requestSeconds = new Histogram({
  name: "http_request_duration_seconds",
  help: "How long requests take",
  // The route is the pattern (/api/orders/:id), never the real address. Otherwise every order would create a new series.
  labelNames: ["method", "route", "status"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

export const cacheAnswers = new Counter({
  name: "cache_answers_total",
  help: "hit: answered from Redis. miss: loaded and kept. away: Redis did not answer.",
  labelNames: ["result"] as const,
  registers: [registry],
});

export const saleEvents = new Counter({
  name: "sale_queue_events_total",
  help: "Flash sales. joined: got a place. admitted: got a turn. ordered: used it. refused: an admission that was invented or copied.",
  labelNames: ["event"] as const,
  registers: [registry],
});

export const jobSeconds = new Histogram({
  name: "job_duration_seconds",
  help: "How long background jobs take",
  // Not "job": Prometheus uses that name for itself.
  labelNames: ["task", "result"] as const,
  buckets: [0.01, 0.1, 0.5, 1, 5, 30, 120],
  registers: [registry],
});

export const deliverySeconds = new Histogram({
  name: "event_delivery_duration_seconds",
  help: "How long consumers take for one order event. done, retry: failed and comes back, dead: failed too often.",
  labelNames: ["consumer", "result"] as const,
  buckets: [0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 10],
  registers: [registry],
});

/** Numbers that are read at the moment someone asks for them. */
export function watchDatabase(pool: Pool): void {
  collectDefaultMetrics({ register: registry });
  new Gauge({
    name: "database_connections",
    help: "Connections of this server",
    labelNames: ["state"],
    registers: [registry],
    collect() {
      this.set({ state: "busy" }, pool.totalCount - pool.idleCount);
      this.set({ state: "idle" }, pool.idleCount);
      this.set({ state: "waiting" }, pool.waitingCount);
    },
  });

  // These come from the database, so every server reports the same truth. Add them up with max, not sum.
  const orders = new Gauge({ name: "shop_orders", help: "Orders in each status", labelNames: ["status"], registers: [registry] });
  const refunds = new Gauge({ name: "shop_refunds_due", help: "Payments that must be sent back", registers: [registry] });
  const dead = new Gauge({ name: "shop_events_dead", help: "Order events that failed too often and wait for a person", registers: [registry] });
  const late = new Gauge({ name: "shop_events_late_seconds", help: "Age of the oldest order event that is not handled yet", registers: [registry] });
  const overdue = new Gauge({
    name: "shop_payment_checks_overdue",
    help: "Payments that should have been checked more than 5 minutes ago",
    registers: [registry],
    async collect() {
      try {
        const [byStatus, payments] = await Promise.all([
          pool.query<{ status: string; count: number }>("SELECT status, count(*) AS count FROM orders GROUP BY status"),
          pool.query<{ refunds: number; overdue: number; dead: number; late: number }>(
            `SELECT (SELECT count(*) FROM payments WHERE status = 'refund_due') AS refunds,
                    (SELECT count(*) FROM payments WHERE next_check_at < now() - interval '5 minutes') AS overdue,
                    (SELECT count(*) FROM event_deliveries WHERE state = 'dead') AS dead,
                    (SELECT coalesce(extract(epoch FROM now() - min(created_at)), 0)::float FROM event_deliveries WHERE state = 'waiting') AS late`,
          ),
        ]);
        orders.reset();
        for (const { status, count } of byStatus.rows) orders.set({ status }, count);
        refunds.set(payments.rows[0]!.refunds);
        overdue.set(payments.rows[0]!.overdue);
        dead.set(payments.rows[0]!.dead);
        late.set(payments.rows[0]!.late);
      } catch (error) {
        // The other numbers matter most when the database is in trouble, so they must still go out.
        log.warn({ err: error }, "Could not count orders for the metrics");
      }
    },
  });
}

/** Has its own port, which is never open to the internet. The numbers tell too much about the business. */
export function serveMetrics(port: number): Server {
  return createServer((req, res) => {
    if (req.url !== "/metrics") return void res.writeHead(404).end();
    void registry.metrics().then(
      (text) => res.writeHead(200, { "Content-Type": registry.contentType }).end(text),
      () => res.writeHead(500).end(),
    );
  }).listen(port);
}

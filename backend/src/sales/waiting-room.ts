import { withTransaction, type Db, type Pool } from "../db/pool.js";
import { ApiError, notFound } from "../http/errors.js";
import { log } from "../observability/log.js";
import { saleEvents } from "../observability/metrics.js";
import type { Admissions, Turn } from "./admission.js";
import { piecesOf } from "./pieces.js";
import { findSale, lockLiveSale, lockSale, saleNotOpen, type Sale } from "./repository.js";

/** Time to fill in the address and press the button. */
const TURN_SECONDS = 180;
/** Turns that nobody took for a moment may be given out together, but never more than these seconds are worth. */
const BURST_SECONDS = 5;
/** All shoppers of one server share one look at the sale per second. */
const LOOK_EVERY_MS = 1_000;
const JOINS_PER_BATCH = 500;

export type PlaceState = "none" | "waiting" | "admitted" | "elsewhere" | "missed" | "ordered";

export interface Place {
  sale: Sale;
  state: PlaceState;
  /** 1 means next. */
  position?: number;
  admission?: string;
  /** Seconds until the turn is over. Not a time of day, because the clock of the browser may be wrong. */
  secondsLeft?: number;
  orderId?: string;
  /** How many more pieces this shopper may buy. */
  allowance?: number;
  /** When to ask again. Left out when nothing will change by itself. */
  askAgainSeconds?: number;
}

interface Join {
  userId: number;
  sessionId: string;
  resolve: () => void;
  reject: (reason: unknown) => void;
}

/**
 * The queue in front of a sale. It lives in PostgreSQL, so several servers can share it and a restart loses nothing.
 * It has no job and no timer: the queue moves when a waiting shopper asks for their position. So when no sale
 * is running, or nobody is waiting, it does no work at all.
 */
export class WaitingRoom {
  private readonly looks = new Map<string, { at: number; sale: Promise<Sale | undefined> }>();
  private readonly joins = new Map<string, Join[]>();

  constructor(
    private readonly pool: Pool,
    private readonly admissions: Admissions,
  ) {}

  /** The sale as it was at most a second ago. Thousands of shoppers asking cost one query per second. */
  async look(saleId: string): Promise<Sale> {
    let look = this.looks.get(saleId);
    if (!look || Date.now() - look.at >= LOOK_EVERY_MS) {
      look = { at: Date.now(), sale: this.moveQueue(saleId) };
      this.looks.set(saleId, look);
      const forget = () => void this.looks.delete(saleId);
      // Invented ids must not fill the memory, and a failure must not be remembered.
      look.sale.then((sale) => (!sale || sale.phase === "over") && forget(), forget);
    }
    const sale = await look.sale;
    if (!sale) throw notFound("Sale");
    return sale;
  }

  /** Where a shopper stands. A shopper whose turn has come gets the admission with it. */
  async placeOf(saleId: string, userId: number, sessionId: string): Promise<Place> {
    const sale = await this.look(saleId);
    const { rows } = await this.pool.query<{ place: number; sessionId: string; admittedUntil: Date | null; secondsLeft: number; orderId: string | null }>(
      `SELECT place, session_id AS "sessionId", admitted_until AS "admittedUntil", order_id AS "orderId",
              ceil(extract(epoch FROM admitted_until - now()))::int AS "secondsLeft"
         FROM sale_tickets WHERE sale_id = $1 AND user_id = $2`,
      [saleId, userId],
    );
    const ticket = rows[0];
    const allowance = async () => Math.max(0, sale.perCustomer - (await piecesOf(this.pool, saleId, userId)));

    if (!ticket) return { sale, state: "none", allowance: await allowance() };
    if (ticket.orderId) return { sale, state: "ordered", orderId: ticket.orderId, allowance: await allowance() };
    if (ticket.admittedUntil && ticket.secondsLeft <= 0) return { sale, state: "missed", allowance: await allowance() };
    if (ticket.sessionId !== sessionId) return { sale, state: "elsewhere" };
    if (ticket.admittedUntil) {
      const admission = this.admissions.issue({ saleId, userId, place: ticket.place, until: ticket.admittedUntil.getTime() }, sessionId);
      return { sale, state: "admitted", admission, secondsLeft: ticket.secondsLeft, allowance: await allowance() };
    }
    const position = Math.max(1, ticket.place - sale.admittedThrough);
    if (sale.phase !== "live") return { sale, state: "waiting", position };
    return { sale, state: "waiting", position, askAgainSeconds: askAgainSeconds(position, sale.admitPerMinute, sale.left) };
  }

  /**
   * Gives a shopper the next free place. Someone who already waits keeps their place, also when they
   * continue in another browser. Someone whose turn is over starts again at the end.
   */
  async join(saleId: string, userId: number, sessionId: string): Promise<Place> {
    const now = await this.placeOf(saleId, userId, sessionId);
    if (now.sale.phase !== "live") throw saleNotOpen(now.sale.phase);
    if (now.state === "waiting" || now.state === "admitted") return now;
    if (now.allowance === 0) throw new ApiError(409, "sale_limit", `You already have ${now.sale.perCustomer} from this sale. That is the most one person can buy.`);
    await new Promise<void>((resolve, reject) => {
      const line = this.joins.get(saleId);
      const join = { userId, sessionId, resolve, reject };
      if (line) line.push(join);
      else {
        this.joins.set(saleId, [join]);
        void this.saveJoins(saleId);
      }
    });
    return this.placeOf(saleId, userId, sessionId);
  }

  /** Uses up a turn for an order. The sale must be locked, so two requests can never use the same turn. */
  async useTurn(tx: Db, { saleId, userId, place }: Turn, sessionId: string, orderId: string): Promise<void> {
    const { rowCount } = await tx.query(
      `UPDATE sale_tickets SET order_id = $5
        WHERE sale_id = $1 AND user_id = $2 AND place = $3 AND session_id = $4 AND order_id IS NULL AND admitted_until > now()`,
      [saleId, userId, place, sessionId, orderId],
    );
    if (!rowCount) throw turnIsOver();
  }

  /**
   * Places are numbered by adding 1 to a counter in the row of the sale, and only one transaction at a time can do
   * that. So while one batch is being saved, everyone else who joins is collected and saved together in the next.
   */
  private async saveJoins(saleId: string): Promise<void> {
    for (let line = this.joins.get(saleId)!; line.length; ) {
      const batch = line.splice(0, JOINS_PER_BATCH);
      try {
        await withTransaction(this.pool, (tx) => addToQueue(tx, saleId, batch));
        // When nobody was waiting, the first ones can go straight in. In a rush this stops by itself.
        const look = await this.looks.get(saleId)?.sale;
        if (!look?.waiting) this.looks.delete(saleId);
        batch.forEach(({ resolve }) => resolve());
      } catch (error) {
        batch.forEach(({ reject }) => reject(error));
      }
    }
    this.joins.delete(saleId);
  }

  /** Lets in the next shoppers if it is time, and returns the sale as it is then. */
  private async moveQueue(saleId: string): Promise<Sale | undefined> {
    const sale = await findSale(this.pool, saleId);
    if (sale?.phase !== "live" || !sale.waiting || !sale.left) return sale;
    const admitted = await withTransaction(this.pool, (tx) => admitNext(tx, saleId));
    return admitted ? findSale(this.pool, saleId) : sale;
  }
}

export const turnIsOver = () => new ApiError(409, "turn_over", "Your turn is over or was already used. Join the queue again.");

/** People at the front ask often. People far back have time. */
function askAgainSeconds(position: number, admitPerMinute: number, left: number): number {
  // Nothing to give out now. A piece only comes back when someone does not pay.
  if (left === 0) return 15;
  const secondsToWait = (position / admitPerMinute) * 60;
  return Math.round(Math.min(15, Math.max(2, secondsToWait / 4)));
}

async function addToQueue(tx: Db, saleId: string, batch: Join[]): Promise<void> {
  await lockLiveSale(tx, saleId);
  // A double click can put the same shopper into one batch twice.
  const joins = [...new Map(batch.map((join) => [join.userId, join])).values()];
  const { rows } = await tx.query<{ added: number }>(
    `WITH asked AS (
       SELECT * FROM unnest($2::int[], $3::uuid[]) WITH ORDINALITY AS a (user_id, session_id, line)
     ), fresh AS (
       -- No ticket yet, or a turn that is over.
       SELECT a.*, row_number() OVER (ORDER BY a.line) AS n
         FROM asked a LEFT JOIN sale_tickets t ON t.sale_id = $1 AND t.user_id = a.user_id
        WHERE t.user_id IS NULL OR t.order_id IS NOT NULL OR t.admitted_until <= now()
     ), moved AS (
       -- Still waiting, now in another browser. The place stays the same.
       UPDATE sale_tickets t SET session_id = a.session_id FROM asked a
        WHERE t.sale_id = $1 AND t.user_id = a.user_id AND a.user_id NOT IN (SELECT user_id FROM fresh)
     ), added AS (
       INSERT INTO sale_tickets (sale_id, user_id, session_id, place)
       SELECT $1, f.user_id, f.session_id, s.last_place + f.n FROM fresh f JOIN flash_sales s ON s.id = $1
       ON CONFLICT (sale_id, user_id) DO UPDATE
         SET session_id = EXCLUDED.session_id, place = EXCLUDED.place, joined_at = now(), admitted_until = NULL, order_id = NULL
       RETURNING 1
     )
     UPDATE flash_sales SET last_place = last_place + (SELECT count(*) FROM added) WHERE id = $1
     RETURNING (SELECT count(*) FROM added) AS added`,
    [saleId, joins.map(({ userId }) => userId), joins.map(({ sessionId }) => sessionId)],
  );
  saleEvents.inc({ event: "joined" }, rows[0]!.added);
}

/**
 * Lets in as many shoppers as all three limits allow. Returns how many.
 * - the speed that the admin chose,
 * - a piece for each: never more people choosing than pieces left,
 * - the people who are waiting.
 * A turn that runs out is no longer counted as "choosing", so the next person in the queue gets it.
 */
async function admitNext(tx: Db, saleId: string): Promise<number> {
  const sale = await lockSale(tx, saleId);
  if (sale.phase !== "live") return 0;
  const { rows } = await tx.query<{ choosing: number; allowed: number }>(
    `SELECT (SELECT count(*) FROM sale_tickets WHERE sale_id = $1 AND order_id IS NULL AND admitted_until > now()) AS choosing,
            floor(extract(epoch FROM now() - greatest(next_admission_at, now() - make_interval(secs => $2))) * admit_per_minute / 60)::int + 1 AS allowed
       FROM flash_sales WHERE id = $1`,
    [saleId, BURST_SECONDS],
  );
  const { choosing, allowed } = rows[0]!;
  const count = Math.min(sale.waiting, sale.left - choosing, allowed);
  if (count <= 0) return 0;
  await tx.query(
    `UPDATE sale_tickets SET admitted_until = now() + make_interval(secs => $4)
      WHERE sale_id = $1 AND place > $2 AND place <= $2 + $3::int`,
    [saleId, sale.admittedThrough, count, TURN_SECONDS],
  );
  await tx.query(
    `UPDATE flash_sales SET admitted_through = admitted_through + $2,
            next_admission_at = greatest(next_admission_at, now() - make_interval(secs => $3)) + make_interval(secs => 60.0 / admit_per_minute) * $2
      WHERE id = $1`,
    [saleId, count, BURST_SECONDS],
  );
  saleEvents.inc({ event: "admitted" }, count);
  log.info({ saleId, count, through: sale.admittedThrough + count }, "shoppers are let in");
  return count;
}

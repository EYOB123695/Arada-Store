import { withTransaction, type Db, type Pool } from "../db/pool.js";
import { ApiError, notFound } from "../http/errors.js";
import { ORDER_COLUMNS, type Order } from "../orders/repository.js";
import { canMove, lockOrder, moveOrder, type OrderStatus } from "../orders/state.js";

/** The lists the team works through. The oldest order comes first where someone is waiting. */
const views = {
  to_pack: { where: "o.status = 'paid'", oldestFirst: true },
  to_ship: { where: "o.status = 'packed'", oldestFirst: true },
  on_the_way: { where: "o.status = 'shipped'", oldestFirst: true },
  refunds: { where: "EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'refund_due')", oldestFirst: true },
  all: { where: "true", oldestFirst: false },
} as const;

export type OrderView = keyof typeof views;
export const orderViews = Object.keys(views) as [OrderView, ...OrderView[]];

export interface OrderRow {
  id: string;
  number: number;
  status: OrderStatus;
  totalMinor: number;
  customer: string;
  subCity: string;
  pieces: number;
  createdAt: Date;
}

export async function listOrders(
  db: Db,
  { view, number, after, limit }: { view: OrderView; number?: number | undefined; after?: number | undefined; limit: number },
): Promise<{ items: OrderRow[]; next: number | null }> {
  const { where, oldestFirst } = views[view];
  const { rows } = await db.query<OrderRow>(
    `SELECT o.id, o.number, o.status, o.total_minor AS "totalMinor", o.contact_name AS customer, o.sub_city AS "subCity",
            (SELECT sum(quantity)::int FROM order_items i WHERE i.order_id = o.id) AS pieces, o.created_at AS "createdAt"
       FROM orders o
      WHERE ${where} AND ($1::int IS NULL OR o.number = $1) AND ($2::int IS NULL OR o.number ${oldestFirst ? ">" : "<"} $2)
      ORDER BY o.number ${oldestFirst ? "ASC" : "DESC"} LIMIT $3`,
    [number, after, limit + 1],
  );
  // One extra row tells us whether there is a next page, without counting everything.
  const items = rows.slice(0, limit);
  return { items, next: rows.length > limit ? items.at(-1)!.number : null };
}

export async function countOrders(db: Db): Promise<Record<Exclude<OrderView, "all">, number>> {
  const { rows } = await db.query<Record<Exclude<OrderView, "all">, number>>(
    `SELECT (SELECT count(*) FROM orders o WHERE ${views.to_pack.where}) AS to_pack,
            (SELECT count(*) FROM orders o WHERE ${views.to_ship.where}) AS to_ship,
            (SELECT count(*) FROM orders o WHERE ${views.on_the_way.where}) AS on_the_way,
            (SELECT count(*) FROM orders o WHERE ${views.refunds.where}) AS refunds`,
  );
  return rows[0]!;
}

export interface AdminOrder extends Omit<Order, "history"> {
  email: string;
  history: { status: OrderStatus; at: string; by: string | null; note: string | null }[];
  packing: "open" | "packed" | "cancelled" | null;
  payments: { id: string; reference: string; status: string; amountMinor: number; createdAt: string }[];
}

export async function findAdminOrder(db: Db, id: string): Promise<AdminOrder> {
  const { rows } = await db.query<AdminOrder>(
    `SELECT ${ORDER_COLUMNS}, u.email, (SELECT t.state FROM packing_tasks t WHERE t.order_id = o.id) AS packing,
            (SELECT json_agg(json_build_object('status', e.status, 'at', e.created_at, 'by', a.name, 'note', e.note) ORDER BY e.id)
               FROM order_events e LEFT JOIN users a ON a.id = e.actor_id WHERE e.order_id = o.id) AS history,
            (SELECT coalesce(json_agg(json_build_object('id', p.id, 'reference', p.tx_ref, 'status', p.status,
                      'amountMinor', p.amount_minor, 'createdAt', p.created_at) ORDER BY p.created_at), '[]')
               FROM payments p WHERE p.order_id = o.id) AS payments
       FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
    [id],
  );
  if (!rows[0]) throw notFound("Order");
  return rows[0];
}

export type FulfilmentStatus = "packed" | "shipped" | "delivered";

export async function fulfilOrder(pool: Pool, id: string, to: FulfilmentStatus, actorId: number, note?: string): Promise<void> {
  await withTransaction(pool, async (tx) => {
    const { rowCount } = await tx.query("SELECT 1 FROM orders WHERE id = $1", [id]);
    if (!rowCount) throw notFound("Order");
    const from = await lockOrder(tx, id);
    // A double click, or a colleague was faster. The order is where it should be.
    if (from === to) return;
    if (!canMove(from, to)) {
      throw new ApiError(409, "order_changed", "This order has changed in the meantime. Reload the page to see where it is now.");
    }
    await moveOrder(tx, id, to, { actorId, note });
  });
}

export interface StockRow {
  id: number;
  slug: string;
  name: string;
  imageUrl: string;
  isActive: boolean;
  stock: number;
  reserved: number;
}

export async function listStock(db: Db): Promise<StockRow[]> {
  const { rows } = await db.query<StockRow>(
    `SELECT id, slug, name, image_url AS "imageUrl", is_active AS "isActive", stock, reserved
       FROM products ORDER BY stock - reserved, name LIMIT 500`,
  );
  return rows;
}

export const stockReasons = ["delivery", "returned", "damaged", "counted"] as const;

export interface StockChange {
  id: string;
  change: number;
  reason: (typeof stockReasons)[number];
}

/**
 * Adds or removes pieces. It takes a difference and not a new total, because a sale may happen
 * between reading the shelf and pressing the button.
 */
export async function changeStock(pool: Pool, productId: number, { id, change, reason }: StockChange, actorId: number): Promise<{ stock: number; reserved: number }> {
  return withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ stock: number; reserved: number }>(
      "SELECT stock, reserved FROM products WHERE id = $1 FOR NO KEY UPDATE",
      [productId],
    );
    const product = rows[0];
    if (!product) throw notFound("Product");
    const { rowCount: known } = await tx.query("SELECT 1 FROM stock_changes WHERE id = $1", [id]);
    if (known) return product;

    const stock = product.stock + change;
    if (stock < product.reserved) {
      throw new ApiError(409, "not_enough_stock", `You can remove at most ${product.stock - product.reserved}. The rest is held for orders.`);
    }
    await tx.query("UPDATE products SET stock = $2, updated_at = now() WHERE id = $1", [productId, stock]);
    await tx.query(
      "INSERT INTO stock_changes (id, product_id, change, stock_after, reason, actor_id) VALUES ($1, $2, $3, $4, $5, $6)",
      [id, productId, change, stock, reason, actorId],
    );
    return { stock, reserved: product.reserved };
  });
}

export interface PastStockChange extends StockChange {
  product: string;
  stockAfter: number;
  by: string | null;
  createdAt: Date;
}

export async function listStockChanges(db: Db): Promise<PastStockChange[]> {
  const { rows } = await db.query<PastStockChange>(
    `SELECT s.id, p.name AS product, s.change, s.stock_after AS "stockAfter", s.reason, u.name AS by, s.created_at AS "createdAt"
       FROM stock_changes s JOIN products p ON p.id = s.product_id LEFT JOIN users u ON u.id = s.actor_id
      ORDER BY s.created_at DESC LIMIT 20`,
  );
  return rows;
}

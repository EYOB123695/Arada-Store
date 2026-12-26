ALTER TABLE orders
  DROP CONSTRAINT orders_status_check,
  ADD CONSTRAINT orders_status_check CHECK (status IN (
    'pending_payment', 'payment_failed', 'expired', 'paid', 'packed', 'shipped', 'delivered', 'needs_refund', 'refunded'));

-- What happened to an order, one row per step. Rows are only added, never changed.
CREATE TABLE order_events (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id   uuid        NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  status     text        NOT NULL,
  -- Who did it. NULL means the shop itself, for example after a payment.
  actor_id   integer     REFERENCES users (id) ON DELETE SET NULL,
  -- For the team only. Customers never see it.
  note       text,
  -- The real time, not the start of the transaction, which may have waited for a lock.
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX order_events_order_idx ON order_events (order_id, id);

-- Orders from before this change: we know when they were placed and when they last changed.
INSERT INTO order_events (order_id, status, created_at) SELECT id, 'pending_payment', created_at FROM orders ORDER BY created_at;
INSERT INTO order_events (order_id, status, created_at)
  SELECT id, status, updated_at FROM orders WHERE status <> 'pending_payment' ORDER BY updated_at;

-- Every change of stock made by hand.
CREATE TABLE stock_changes (
  -- Made by the browser, so a double click cannot add the same delivery twice.
  id          uuid        PRIMARY KEY,
  product_id  integer     NOT NULL REFERENCES products (id),
  change      integer     NOT NULL CHECK (change <> 0),
  stock_after integer     NOT NULL,
  reason      text        NOT NULL CHECK (reason IN ('delivery', 'returned', 'damaged', 'counted')),
  actor_id    integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_changes_created_idx ON stock_changes (created_at DESC);

-- "My orders" and the admin list page by order number.
DROP INDEX orders_user_idx;
CREATE INDEX orders_user_idx ON orders (user_id, number DESC);
CREATE INDEX orders_status_idx ON orders (status, number);
CREATE INDEX payments_refund_due_idx ON payments (order_id) WHERE status = 'refund_due';

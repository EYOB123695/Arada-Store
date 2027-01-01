-- A limited number of pieces of one product, at a lower price, for a limited time.
CREATE TABLE flash_sales (
  -- Made by the browser of the admin, so a double click cannot start the same sale twice.
  id                uuid        PRIMARY KEY,
  product_id        integer     NOT NULL REFERENCES products (id),
  price_minor       integer     NOT NULL CHECK (price_minor > 0),
  quantity          integer     NOT NULL CHECK (quantity > 0),
  per_customer      integer     NOT NULL CHECK (per_customer BETWEEN 1 AND 20),
  admit_per_minute  integer     NOT NULL CHECK (admit_per_minute BETWEEN 1 AND 6000),
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL CHECK (ends_at > starts_at),
  -- Set when a person stops the sale before its time.
  ended_at          timestamptz,
  created_by        integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),

  -- Pieces in unpaid and paid orders. The last line of defence: even a bug in the code cannot sell more than promised.
  taken             integer     NOT NULL DEFAULT 0,
  CONSTRAINT flash_sales_taken_check CHECK (taken BETWEEN 0 AND quantity),

  -- The queue. Places are numbered 1, 2, 3… without gaps, and everyone up to admitted_through had a turn.
  -- So a shopper's position is a subtraction, and nobody has to count thousands of rows.
  last_place        integer     NOT NULL DEFAULT 0,
  admitted_through  integer     NOT NULL DEFAULT 0 CHECK (admitted_through <= last_place),
  next_admission_at timestamptz NOT NULL
);
CREATE INDEX flash_sales_ends_idx ON flash_sales (ends_at);

-- Two sales of one product at the same time would make the price unclear. gist needs this to compare plain numbers.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE flash_sales ADD CONSTRAINT flash_sales_no_overlap
  EXCLUDE USING gist (product_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (ended_at IS NULL);

-- One row per shopper and sale. That is what makes joining twice harmless.
CREATE TABLE sale_tickets (
  sale_id         uuid        NOT NULL REFERENCES flash_sales (id) ON DELETE CASCADE,
  user_id         integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- The sign-in that may use the turn. Not a foreign key: after signing out the turn must stay unusable, not disappear.
  session_id      uuid        NOT NULL,
  place           integer     NOT NULL,
  joined_at       timestamptz NOT NULL DEFAULT now(),
  -- NULL while waiting. Afterwards the time until which this shopper may order.
  admitted_until  timestamptz,
  -- The order that used up the turn.
  order_id        uuid        REFERENCES orders (id),
  PRIMARY KEY (sale_id, user_id),
  UNIQUE (sale_id, place)
);
-- "How many people are choosing right now?"
CREATE INDEX sale_tickets_open_idx ON sale_tickets (sale_id, admitted_until) WHERE admitted_until IS NOT NULL AND order_id IS NULL;
CREATE INDEX sale_tickets_user_idx ON sale_tickets (user_id);
CREATE INDEX sale_tickets_order_idx ON sale_tickets (order_id) WHERE order_id IS NOT NULL;

-- NULL for every normal order, so this changes nothing for the orders we already have.
ALTER TABLE orders ADD COLUMN sale_id uuid REFERENCES flash_sales (id);
CREATE INDEX orders_sale_idx ON orders (sale_id, user_id) WHERE sale_id IS NOT NULL;

CREATE TABLE orders (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The short number people read out on the phone. The id is what addresses use, because it cannot be guessed.
  number           integer     GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
  user_id          integer     NOT NULL REFERENCES users (id),
  status           text        NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment', 'paid')),
  total_minor      bigint      NOT NULL CHECK (total_minor > 0),
  currency         text        NOT NULL DEFAULT 'ETB' CHECK (currency = 'ETB'),
  contact_name     text        NOT NULL,
  contact_phone    text        NOT NULL,
  sub_city         text        NOT NULL,
  address_line     text        NOT NULL,
  idempotency_key  text        NOT NULL,
  request_hash     bytea       NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  -- This is what makes a double click safe: the database itself refuses a second order with the same key.
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX orders_user_idx ON orders (user_id, created_at DESC);

CREATE TABLE order_items (
  order_id         uuid    NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id       integer NOT NULL REFERENCES products (id),
  -- Copies, so an old order never changes when the product does.
  product_name     text    NOT NULL,
  unit_price_minor integer NOT NULL CHECK (unit_price_minor > 0),
  quantity         integer NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  PRIMARY KEY (order_id, product_id)
);
CREATE INDEX order_items_product_idx ON order_items (product_id);

-- One row for each time we ask Chapa for a payment page. An order can have several.
CREATE TABLE payments (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id      uuid        NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  tx_ref        text        NOT NULL UNIQUE,
  status        text        NOT NULL DEFAULT 'starting' CHECK (status IN ('starting', 'open', 'succeeded', 'failed')),
  amount_minor  bigint      NOT NULL CHECK (amount_minor > 0),
  checkout_url  text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_order_idx ON payments (order_id, created_at DESC);

-- The outbox. Every change of an order already writes a row in order_events, in the same transaction.
-- Now it also writes one row here for each part of the shop that must react. So either the order changed and
-- the work is written down, or neither happened.
CREATE TABLE event_deliveries (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id     bigint      NOT NULL REFERENCES order_events (id) ON DELETE CASCADE,
  consumer     text        NOT NULL,
  -- dead: failed too often. It waits for a person.
  state        text        NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'done', 'dead')),
  attempts     integer     NOT NULL DEFAULT 0,
  -- A worker that takes a delivery moves this into the future. If the worker dies, the time passes and another one takes it.
  next_try_at  timestamptz NOT NULL DEFAULT now(),
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  UNIQUE (event_id, consumer)
);
-- Workers look only at these few rows, so finished ones cost nothing.
CREATE INDEX event_deliveries_waiting_idx ON event_deliveries (next_try_at, id) WHERE state = 'waiting';
CREATE INDEX event_deliveries_dead_idx ON event_deliveries (id) WHERE state = 'dead';
CREATE INDEX event_deliveries_finished_idx ON event_deliveries (finished_at) WHERE state = 'done';

-- One per order. The primary key is what makes a repeated event harmless.
CREATE TABLE receipts (
  order_id     uuid        PRIMARY KEY REFERENCES orders (id) ON DELETE CASCADE,
  number       integer     GENERATED ALWAYS AS IDENTITY (START WITH 5001) UNIQUE,
  total_minor  bigint      NOT NULL CHECK (total_minor > 0),
  -- A copy, so a receipt never changes.
  lines        jsonb       NOT NULL,
  paid_at      timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE packing_tasks (
  order_id     uuid        PRIMARY KEY REFERENCES orders (id) ON DELETE CASCADE,
  state        text        NOT NULL CHECK (state IN ('open', 'packed', 'cancelled')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- stock    = pieces that are physically ours to sell
-- reserved = pieces promised to orders that are not paid yet
-- What a new buyer can have is stock - reserved.
ALTER TABLE products
  ADD COLUMN reserved integer NOT NULL DEFAULT 0,
  -- The last line of defence. Even a bug in the code cannot promise more than we have.
  ADD CONSTRAINT products_reserved_check CHECK (reserved BETWEEN 0 AND stock);

ALTER TABLE orders
  DROP CONSTRAINT orders_status_check,
  ADD CONSTRAINT orders_status_check CHECK (status IN ('pending_payment', 'paid', 'expired', 'needs_refund')),
  -- Where the pieces of this order are now: promised, gone, or back on the shelf.
  ADD COLUMN stock_state text NOT NULL DEFAULT 'released' CHECK (stock_state IN ('held', 'sold', 'released')),
  ADD COLUMN expires_at timestamptz;

-- Orders from before this change never held any stock.
UPDATE orders SET status = 'expired' WHERE status = 'pending_payment';
UPDATE orders SET stock_state = 'sold' WHERE status = 'paid';

ALTER TABLE orders ADD CONSTRAINT orders_pending_holds_stock
  CHECK (status <> 'pending_payment' OR (stock_state = 'held' AND expires_at IS NOT NULL));

-- The expiry job looks only at these few rows.
CREATE INDEX orders_waiting_idx ON orders (expires_at) WHERE status = 'pending_payment';

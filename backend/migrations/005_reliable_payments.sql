ALTER TABLE orders
  DROP CONSTRAINT orders_status_check,
  ADD CONSTRAINT orders_status_check CHECK (status IN (
    'pending_payment', 'payment_failed', 'expired', 'paid', 'needs_refund', 'refunded'));

ALTER TABLE payments
  DROP CONSTRAINT payments_status_check,
  -- refund_due: the money arrived, but we cannot give goods for it (too late, paid twice, wrong amount).
  ADD CONSTRAINT payments_status_check CHECK (status IN (
    'starting', 'open', 'failed', 'succeeded', 'refund_due', 'refunded')),
  ADD COLUMN chapa_reference text,
  ADD COLUMN checks          integer     NOT NULL DEFAULT 0,
  -- When to ask Chapa again. NULL means there is nothing left to find out.
  ADD COLUMN next_check_at   timestamptz;

UPDATE payments SET next_check_at = now() WHERE status = 'open';
CREATE INDEX payments_next_check_idx ON payments (next_check_at) WHERE next_check_at IS NOT NULL;

-- Every message from Chapa is kept. The unique hash makes a repeated message easy to spot.
CREATE TABLE payment_messages (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  body_hash    bytea       NOT NULL UNIQUE,
  tx_ref       text        NOT NULL,
  event        text        NOT NULL,
  body         jsonb       NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now(),
  handled_at   timestamptz
);
CREATE INDEX payment_messages_tx_ref_idx ON payment_messages (tx_ref);

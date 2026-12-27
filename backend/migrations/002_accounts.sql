CREATE TABLE users (
  id            integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text        NOT NULL,
  name          text        NOT NULL,
  password_hash text        NOT NULL,
  role          text        NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
-- Selam@Example.com and selam@example.com are the same person.
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE sessions (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Only a SHA-256 of the cookie is stored, so a copy of this table cannot be used to sign in.
  token_hash          bytea       NOT NULL UNIQUE,
  previous_token_hash bytea       UNIQUE,
  rotated_at          timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

-- Counters live in PostgreSQL so that every API instance sees the same numbers.
CREATE TABLE rate_limits (
  key        text        PRIMARY KEY,
  hits       integer     NOT NULL,
  resets_at  timestamptz NOT NULL
);
CREATE INDEX rate_limits_resets_idx ON rate_limits (resets_at);

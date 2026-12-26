CREATE TABLE categories (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug       text    NOT NULL UNIQUE,
  name       text    NOT NULL,
  position   integer NOT NULL DEFAULT 0
);

CREATE TABLE products (
  id          integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug        text        NOT NULL UNIQUE,
  name        text        NOT NULL,
  description text        NOT NULL,
  -- Money is stored in the smallest unit (santim), never as a float.
  price_minor integer     NOT NULL CHECK (price_minor > 0),
  category_id integer     NOT NULL REFERENCES categories (id),
  image_url   text        NOT NULL,
  image_alt   text        NOT NULL,
  stock       integer     NOT NULL DEFAULT 0 CHECK (stock >= 0),
  is_active   boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Serves "products in this category" and the foreign key check.
CREATE INDEX products_category_idx ON products (category_id) WHERE is_active;

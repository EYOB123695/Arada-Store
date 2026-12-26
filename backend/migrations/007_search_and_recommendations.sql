-- Finds words that look alike by comparing groups of three letters.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- The searchable words of a product, kept up to date by PostgreSQL itself. A word in the name (A) counts more than one in the text (B).
ALTER TABLE products ADD COLUMN search_words tsvector NOT NULL
  GENERATED ALWAYS AS (setweight(to_tsvector('english', name), 'A') || setweight(to_tsvector('english', description), 'B')) STORED;

CREATE INDEX products_search_idx ON products USING gin (search_words);
CREATE INDEX products_name_trigrams_idx ON products USING gin (name gin_trgm_ops);

-- One index for each order that the shop offers, so a page is read straight from the index instead of sorting everything.
CREATE INDEX products_newest_idx ON products (created_at DESC, id DESC) WHERE is_active;
CREATE INDEX products_price_idx ON products (price_minor, id) WHERE is_active;
DROP INDEX products_category_idx;
CREATE INDEX products_category_idx ON products (category_id, created_at DESC, id DESC) WHERE is_active;
CREATE INDEX products_category_price_idx ON products (category_id, price_minor, id) WHERE is_active;

-- Which products are bought in the same order. Counting this for every visitor would be slow, so a job refreshes it.
CREATE MATERIALIZED VIEW bought_together AS
WITH bought AS (
  SELECT i.order_id, i.product_id
    FROM order_items i JOIN orders o ON o.id = i.order_id
   WHERE o.status IN ('paid', 'packed', 'shipped', 'delivered') AND o.created_at > now() - interval '1 year'
), popularity AS (
  SELECT product_id, count(*) AS orders FROM bought GROUP BY product_id
), pairs AS (
  SELECT a.product_id, b.product_id AS other_id, count(*) AS orders
    FROM bought a JOIN bought b ON b.order_id = a.order_id AND b.product_id <> a.product_id
   GROUP BY 1, 2
  -- Once can be chance.
  HAVING count(*) >= 2
)
SELECT product_id, other_id, orders, score, place FROM (
  SELECT pairs.*, score, row_number() OVER (PARTITION BY pairs.product_id ORDER BY score DESC, other_id) AS place
    FROM pairs
    JOIN popularity mine ON mine.product_id = pairs.product_id
    JOIN popularity other ON other.product_id = pairs.other_id
   -- Dividing by how popular both are. Otherwise the best seller would be suggested next to everything.
   CROSS JOIN LATERAL (SELECT pairs.orders / sqrt(mine.orders::float8 * other.orders) AS score) s
) ranked
WHERE place <= 12;
-- Needed to refresh it while people keep reading it. Also serves the lookup.
CREATE UNIQUE INDEX bought_together_idx ON bought_together (product_id, place);

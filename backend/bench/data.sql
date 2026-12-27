-- Made-up data for measuring: 100,000 products and 200,000 paid orders with 1 to 4 products each.
-- setseed makes every run create the same data.
SELECT setseed(0.42);

INSERT INTO products (slug, name, description, price_minor, category_id, image_url, image_alt, stock, created_at)
SELECT 'bench-' || n,
       colour || ' ' || material || ' ' || thing,
       'A ' || lower(colour) || ' ' || lower(thing) || ' made of ' || lower(material) || ' in ' || town || ', for ' || purpose || '.',
       (100 + floor(random() * 90000))::int * 100, c.id, '/products/plain-white-mug.webp', thing, floor(random() * 200)::int,
       now() - random() * interval '700 days'
  FROM (SELECT n,
               (ARRAY['Red','Blue','Green','Black','White','Brown','Golden','Grey','Pink','Teal'])[1 + floor(random() * 10)] AS colour,
               (ARRAY['Leather','Cotton','Clay','Wooden','Silver','Woollen','Glass','Copper','Linen','Bamboo','Stone','Steel'])[1 + floor(random() * 12)] AS material,
               (ARRAY['Mug','Backpack','Scarf','Lamp','Basket','Necklace','Jacket','Candle','Chair','Blanket','Teapot','Wallet','Bracelet',
                      'Cushion','Plate','Vase','Bottle','Notebook','Sandals','Umbrella','Tray','Mirror','Clock','Rug','Apron'])[1 + floor(random() * 25)] AS thing,
               (ARRAY['Addis Ababa','Bahir Dar','Hawassa','Gondar','Harar','Jimma','Mekelle','Dire Dawa'])[1 + floor(random() * 8)] AS town,
               (ARRAY['the kitchen','long journeys','a gift','the living room','cold evenings','the office','every day','the garden'])[1 + floor(random() * 8)] AS purpose,
               1 + floor(random() * (SELECT count(*) FROM categories))::int AS category
          FROM generate_series(1, 100000) n) made
  JOIN (SELECT id, row_number() OVER (ORDER BY id) AS place FROM categories) c ON c.place = made.category;

INSERT INTO users (email, name, password_hash) VALUES ('bench@example.com', 'Bench', 'none');
INSERT INTO orders (user_id, status, total_minor, contact_name, contact_phone, sub_city, address_line, idempotency_key, request_hash, stock_state, created_at)
SELECT u.id, 'paid', 1000, 'Bench', '0911234567', 'Arada', 'Bench street', 'bench-' || n, '\x00', 'sold', now() - random() * interval '300 days'
  FROM users u, generate_series(1, 200000) n WHERE u.email = 'bench@example.com';
-- Squaring the random number makes a few products much more popular than the rest, as in a real shop.
INSERT INTO order_items (order_id, product_id, product_name, unit_price_minor, quantity)
SELECT DISTINCT ON (o.id, p.id) o.id, p.id, p.name, p.price_minor, 1
  FROM (SELECT id, 1 + floor(random() * 4)::int AS size FROM orders) o
 CROSS JOIN LATERAL (SELECT 1 + floor(power(random(), 3) * 100000)::int AS place FROM generate_series(1, o.size)) pick
  JOIN (SELECT id, name, price_minor, row_number() OVER (ORDER BY id) AS place FROM products) p ON p.place = pick.place;

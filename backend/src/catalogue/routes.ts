import { Router } from "express";
import { z } from "zod";
import type { Cache } from "../cache/cache.js";
import type { Pool } from "../db/pool.js";
import { notFound } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { findProduct, listBoughtTogether, listCategories, listProducts } from "./repository.js";

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes.").max(80);

// Lists may show stock that is this old. The cart and the checkout always ask the database.
const LIST_SECONDS = 60;

const listQuery = z.object({
  category: slug.optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.enum(["best", "newest", "price_asc", "price_desc", "name"]).default("best"),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  // Deep offsets make PostgreSQL walk and throw away every skipped row.
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

export function catalogueRoutes(pool: Pool, cache: Cache): Router {
  const router = Router();

  router.get("/categories", async (_req, res) => {
    res.json({ items: await cache.remember("categories", 300, () => listCategories(pool)) });
  });

  router.get("/products", async (req, res) => {
    const query = validate(listQuery, req.query);
    // The order of the parts is fixed, so the same question always has the same key.
    const key = `products:${JSON.stringify([query.search?.toLowerCase(), query.category, query.sort, query.limit, query.offset])}`;
    const { items, total, similar } = await cache.remember(key, LIST_SECONDS, () => listProducts(pool, query));
    res.json({ items, total, similar, limit: query.limit, offset: query.offset });
  });

  router.get("/products/:slug/bought-together", async (req, res) => {
    const { slug: name } = validate(z.object({ slug }), req.params);
    res.json({ items: await cache.remember(`together:${name}`, LIST_SECONDS, () => listBoughtTogether(pool, name, 4)) });
  });

  // Not cached: it is one quick lookup, and the page where people buy should show the real stock.
  router.get("/products/:slug", async (req, res) => {
    const product = await findProduct(pool, validate(z.object({ slug }), req.params).slug);
    if (!product) throw notFound("Product");
    res.json(product);
  });

  return router;
}

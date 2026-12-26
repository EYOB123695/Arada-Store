import { Router } from "express";
import { z } from "zod";
import type { Pool } from "../db/pool.js";
import { notFound } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { findProduct, listCategories, listProducts } from "./repository.js";

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes.").max(80);

const listQuery = z.object({
  category: slug.optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.enum(["newest", "price_asc", "price_desc", "name"]).default("newest"),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  // Deep offsets make PostgreSQL walk and throw away every skipped row.
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

export function catalogueRoutes(pool: Pool): Router {
  const router = Router();

  router.get("/categories", async (_req, res) => {
    res.json({ items: await listCategories(pool) });
  });

  router.get("/products", async (req, res) => {
    const query = validate(listQuery, req.query);
    const { items, total } = await listProducts(pool, query);
    res.json({ items, total, limit: query.limit, offset: query.offset });
  });

  router.get("/products/:slug", async (req, res) => {
    const product = await findProduct(pool, validate(z.object({ slug }), req.params).slug);
    if (!product) throw notFound("Product");
    res.json(product);
  });

  return router;
}

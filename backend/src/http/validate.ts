import type { z } from "zod";
import { ApiError } from "./errors.js";

/** Checks untrusted input and returns a typed value, or fails with one message per field. */
export function validate<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ApiError(
    400,
    "validation_failed",
    "Some fields are not valid.",
    result.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
  );
}

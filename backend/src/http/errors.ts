import type { ErrorRequestHandler, RequestHandler } from "express";
import { log } from "../observability/log.js";

/** An error that is safe to show to the caller. Anything else becomes a plain 500. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new ApiError(404, "not_found", `${what} was not found.`);

export const unknownRoute: RequestHandler = () => {
  throw new ApiError(404, "route_not_found", "This address does not exist.");
};

/** Every failure leaves the API in the same shape: { error: { code, message, details? } }. */
export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const known = toApiError(error);
  if (!known) log.error({ err: error }, "unexpected error");
  const { status, code, message, details } =
    known ?? new ApiError(500, "internal_error", "Something went wrong on our side. Please try again.");
  res.status(status).json({ error: { code, message, ...(details === undefined ? {} : { details }) } });
};

function toApiError(error: unknown): ApiError | undefined {
  if (error instanceof ApiError) return error;
  // Errors raised by express.json() carry a type.
  const type = error instanceof Error && "type" in error ? error.type : undefined;
  if (type === "entity.parse.failed") return new ApiError(400, "invalid_json", "The request body is not valid JSON.");
  if (type === "entity.too.large") return new ApiError(413, "body_too_large", "The request body is too large.");
  // Express raises this for a path such as /products/%E0%A4%A.
  if (error instanceof URIError) return new ApiError(400, "invalid_url", "The address is not valid.");
  return undefined;
}

import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends the browser's /api calls on to the Express API. The browser only ever sees one address,
 * so the session cookie is first-party and no CORS rules are needed.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  return NextResponse.rewrite(new URL(pathname + search, process.env.API_URL ?? "http://localhost:4000"));
}

// Chapa's routes still live in Next.js.
export const config = { matcher: "/api/((?!chapa/).*)" };

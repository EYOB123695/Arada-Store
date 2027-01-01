import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { ApiRequestError, apiGet } from "@/lib/api";
import type { User } from "@/lib/types";

/** Calls the API as the visitor, by passing their cookies on. Never cached between visitors. */
export async function apiGetAsUser<T>(path: string): Promise<T> {
  return apiGet<T>(path, { cache: "no-store", headers: { cookie: (await cookies()).toString() } });
}

// The names the API gives its session cookie, with and without HTTPS. See backend/src/auth/middleware.ts.
const SESSION_COOKIES = ["__Host-arada_session", "arada_session"];

/** The signed-in user, or null. Asked at most once while a page renders. */
export const getUser = cache(async (): Promise<User | null> => {
  // Without a session cookie the answer is known, so these visitors never wait for the API.
  const sent = await cookies();
  if (!SESSION_COOKIES.some((name) => sent.has(name))) return null;
  try {
    return (await apiGetAsUser<{ user: User }>("/auth/me")).user;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) return null;
    throw error;
  }
});

/** For pages that need an account. This is for convenience only: the API checks every request again. */
export async function requireUser(returnTo: string): Promise<User> {
  return (await getUser()) ?? redirect(`/login?next=${encodeURIComponent(returnTo)}`);
}

/** For the pages of the team. Others see "not found", so the pages do not give themselves away. */
export async function requireAdmin(returnTo: string): Promise<User> {
  const user = await requireUser(returnTo);
  return user.role === "admin" ? user : notFound();
}

/** Like apiGetAsUser, but a missing or badly written id becomes the "not found" page. */
export async function apiGetOrNotFound<T>(path: string): Promise<T> {
  try {
    return await apiGetAsUser<T>(path);
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  }
}

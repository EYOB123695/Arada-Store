import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ApiRequestError, apiGet } from "@/lib/api";
import type { User } from "@/lib/types";

/** Calls the API as the visitor, by passing their cookies on. Never cached between visitors. */
export async function apiGetAsUser<T>(path: string): Promise<T> {
  return apiGet<T>(path, { cache: "no-store", headers: { cookie: (await cookies()).toString() } });
}

/** The signed-in user, or null. Asked at most once while a page renders. */
export const getUser = cache(async (): Promise<User | null> => {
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

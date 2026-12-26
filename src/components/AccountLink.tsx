"use client";

import { UserRound } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";

/** Signed-in state still lives in the browser until the login service moves to our own API. */
const hasToken = () => localStorage.getItem("platzi_access_token") !== null;
const subscribe = (notify: () => void) => {
  window.addEventListener("arada-auth", notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener("arada-auth", notify);
    window.removeEventListener("storage", notify);
  };
};

export default function AccountLink() {
  const signedIn = useSyncExternalStore(subscribe, hasToken, () => false);
  return (
    <Link
      href={signedIn ? "/profile" : "/login"}
      className="inline-flex h-11 items-center gap-2 rounded-md px-3 font-semibold hover:bg-muted"
    >
      <UserRound aria-hidden="true" className="size-5" />
      <span className="max-sm:sr-only">{signedIn ? "Account" : "Sign in"}</span>
    </Link>
  );
}

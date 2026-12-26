"use client";

import { UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { useSessionStore } from "@/store/useSessionStore";

export default function AccountLink() {
  const { user, refresh } = useSessionStore();

  useEffect(() => {
    void refresh();
    // A shopper may leave a tab open for days, so ask again when they come back to it.
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  return (
    <Link
      href={user ? "/profile" : "/login"}
      className="inline-flex h-11 items-center gap-2 rounded-md px-3 font-semibold hover:bg-muted"
    >
      <UserRound aria-hidden="true" className="size-5" />
      <span className="max-sm:sr-only">{user ? "Account" : "Sign in"}</span>
    </Link>
  );
}

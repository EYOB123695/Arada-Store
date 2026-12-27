"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import MessagePage from "@/components/MessagePage";
import { Button } from "@/components/ui/button";
import { getUserProfile, type UserProfile } from "@/lib/platzi-auth";

function clearTokens() {
  localStorage.removeItem("platzi_access_token");
  localStorage.removeItem("platzi_refresh_token");
  window.dispatchEvent(new Event("arada-auth"));
}

export default function ProfileView() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem("platzi_access_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    getUserProfile(token)
      .then(setUser)
      .catch(() => {
        clearTokens();
        setExpired(true);
      });
  }, [router]);

  if (expired) {
    return (
      <MessagePage
        title="Please sign in again"
        actions={
          <Button asChild>
            <Link href="/login">Sign in</Link>
          </Button>
        }
      >
        <p>You were signed out because your last visit was a while ago.</p>
      </MessagePage>
    );
  }

  if (!user) {
    return (
      <div role="status" className="shell pt-10 md:pt-14">
        <span className="sr-only">Loading your account</span>
        <div aria-hidden="true" className="skeleton h-12 w-72 max-w-full" />
        <div aria-hidden="true" className="skeleton mt-8 h-32 max-w-xl" />
      </div>
    );
  }

  return (
    <div className="shell pt-10 md:pt-14">
      <h1 className="display text-4xl md:text-5xl">Hello, {user.name}</h1>
      <dl className="mt-8 max-w-xl divide-y border-y">
        <div className="grid gap-1 py-4 sm:grid-cols-[8rem_1fr]">
          <dt className="text-muted-foreground">Email</dt>
          <dd className="font-semibold break-all">{user.email}</dd>
        </div>
        <div className="grid gap-1 py-4 sm:grid-cols-[8rem_1fr]">
          <dt className="text-muted-foreground">Account type</dt>
          <dd className="font-semibold capitalize">{user.role}</dd>
        </div>
      </dl>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/#products">Keep shopping</Link>
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            clearTokens();
            router.push("/");
          }}
        >
          Sign out
        </Button>
      </div>
    </div>
  );
}

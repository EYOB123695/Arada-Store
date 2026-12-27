import type { Metadata } from "next";
import Link from "next/link";
import SignOutButton from "@/components/auth/SignOutButton";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Your account" };

export default async function ProfilePage() {
  const user = await requireUser("/profile");
  return (
    <div className="shell pt-10 md:pt-14">
      <h1 className="display text-4xl break-words md:text-5xl">Hello, {user.name}</h1>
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
          <Link href="/orders">Your orders</Link>
        </Button>
        {user.role === "admin" && (
          <Button asChild variant="outline">
            <Link href="/admin/orders">Run the shop</Link>
          </Button>
        )}
        <SignOutButton />
      </div>
    </div>
  );
}

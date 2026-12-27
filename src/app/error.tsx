"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  return (
    <main className="min-h-screen grid place-content-center gap-4 text-center px-4">
      <h1 className="text-2xl font-bold">The shop did not load</h1>
      <p className="text-muted-foreground">Our server did not answer. Your cart is safe on this device.</p>
      <Button onClick={() => unstable_retry()} className="mx-auto">
        Try again
      </Button>
    </main>
  );
}

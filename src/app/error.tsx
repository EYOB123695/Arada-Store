"use client";

import MessagePage from "@/components/MessagePage";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  return (
    <MessagePage title="This page did not load" actions={<Button onClick={() => unstable_retry()}>Try again</Button>}>
      <p>The shop’s server did not answer. Your cart is saved on this device, so nothing is lost.</p>
    </MessagePage>
  );
}

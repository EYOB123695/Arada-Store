"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiProblem, callApi } from "@/lib/browser-api";

export default function SignOutButton() {
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });

  async function signOut() {
    setState({ busy: true });
    try {
      await callApi("POST", "/auth/logout");
      // A full page load also forgets every page Next.js kept in memory for this user.
      window.location.assign("/");
    } catch (error) {
      setState({ busy: false, error: error instanceof ApiProblem ? error.message : "You are still signed in. Try again." });
    }
  }

  return (
    <>
      <Button variant="outline" disabled={state.busy} onClick={signOut}>
        Sign out
      </Button>
      {state.error && (
        <p role="alert" className="w-full font-medium text-destructive">
          {state.error}
        </p>
      )}
    </>
  );
}

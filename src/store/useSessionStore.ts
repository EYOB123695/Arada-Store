import { create } from "zustand";
import { callApi } from "@/lib/browser-api";
import type { User } from "@/lib/types";

interface SessionStore {
  /** undefined until the first answer arrives. */
  user: User | null | undefined;
  setUser: (user: User | null) => void;
  /** Asks who is signed in. The same call renews the session cookie when it is due. */
  refresh: () => Promise<void>;
}

export const useSessionStore = create<SessionStore>()((set) => ({
  user: undefined,
  setUser: (user) => set({ user }),
  refresh: async () => {
    try {
      set({ user: (await callApi<{ user: User | null }>("GET", "/auth/session")).user });
    } catch {
      // The header is not the place for an error. Pages that need the user show their own.
    }
  },
}));

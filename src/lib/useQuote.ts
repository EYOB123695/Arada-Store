import { useCallback, useEffect, useState } from "react";
import { ApiProblem, callApi } from "@/lib/browser-api";
import type { Quote } from "@/lib/types";
import type { CartItem } from "@/store/useCartStore";

export interface QuoteState {
  /** Undefined while loading. Stays visible while a newer one loads. */
  quote?: Quote;
  /** True when `quote` belongs to the cart as it is now. */
  isCurrent: boolean;
  error?: string;
  reload: () => void;
}

/** Asks the server for today's prices and stock. The prices saved in the browser may be old. */
export function useQuote(items: CartItem[] | null): QuoteState {
  const request = items?.length ? JSON.stringify(items.map(({ id, quantity }) => ({ productId: Number(id), quantity }))) : "";
  const [result, setResult] = useState<{ request: string; quote?: Quote; error?: string }>({ request: "" });
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!request) return;
    let ignore = false;
    callApi<Quote>("POST", "/cart/quote", { items: JSON.parse(request) as unknown })
      .then((quote) => !ignore && setResult({ request, quote }))
      .catch((error: unknown) => {
        if (!ignore) setResult({ request, error: error instanceof ApiProblem ? error.message : "The prices did not load." });
      });
    return () => {
      ignore = true;
    };
  }, [request, round]);

  const reload = useCallback(() => setRound((value) => value + 1), []);
  return { quote: result.quote, error: result.error, isCurrent: result.request === request && !!result.quote, reload };
}

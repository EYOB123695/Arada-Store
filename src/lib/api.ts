import "server-only";

/** Address of the Express API, as seen from the Next.js server. The browser never uses it. */
export const API_URL = process.env.API_URL ?? "http://localhost:4000";

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

// On free hosting the API sleeps when nobody visits, and needs up to a minute to wake.
// Keep this below `maxDuration` in the root layout, or the host stops the page first.
const WAKE_UP_MS = 70_000;
const RETRY_AFTER_MS = 1_000;
/** What a host answers while the API behind it is still starting. */
const STARTING = new Set([502, 503, 504]);

/** Only for reading: it may send the same request more than once. */
export async function apiGet<T>(path: string, init?: RequestInit): Promise<T> {
  const deadline = Date.now() + WAKE_UP_MS;
  const signal = AbortSignal.timeout(WAKE_UP_MS);
  const ask = () => fetch(`${API_URL}/api${path}`, { ...init, signal });

  let response = await ask();
  while (STARTING.has(response.status) && Date.now() + RETRY_AFTER_MS < deadline) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    response = await ask();
  }
  if (!response.ok) throw new ApiRequestError(response.status, `API answered ${response.status} for ${path}`);
  return (await response.json()) as T;
}

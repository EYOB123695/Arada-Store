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

export async function apiGet<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}/api${path}`, { signal: AbortSignal.timeout(8_000), ...init });
  if (!response.ok) throw new ApiRequestError(response.status, `API answered ${response.status} for ${path}`);
  return (await response.json()) as T;
}

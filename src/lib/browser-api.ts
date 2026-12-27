interface ErrorBody {
  error?: { code?: string; message?: string; details?: unknown };
}

/** What the API said went wrong. `message` is written for shoppers and can be shown as it is. */
export class ApiProblem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const OFFLINE = "The shop did not answer. Check your connection and try again.";

/** Calls our API from the browser. The session cookie goes along by itself. */
export async function callApi<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiProblem(0, "offline", OFFLINE);
  }
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (response.ok && data !== null) return data as T;
  const { code = "unknown", message = OFFLINE, details } = (data as ErrorBody | null)?.error ?? {};
  throw new ApiProblem(response.status, code, message, details);
}

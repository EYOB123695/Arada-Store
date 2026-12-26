/** Accepts only addresses inside the shop, so a link cannot send someone to another site after sign-in. */
export function safePath(value: unknown, fallback = "/profile"): string {
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  try {
    const url = new URL(value, "http://shop.invalid");
    return url.origin === "http://shop.invalid" ? url.pathname + url.search + url.hash : fallback;
  } catch {
    return fallback;
  }
}

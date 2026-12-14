/**
 * Attaches the signed-in session to /api/beta calls.
 *
 * Several screens call fetch() directly. Installing this once, before those
 * screens render, keeps every beta request authenticated without editing each
 * call site.
 */

let installed = false;
let accessToken = "";
let originalFetch: typeof window.fetch | null = null;

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function isBetaApi(url: string): boolean {
  if (url.startsWith("/api/beta/") || url === "/api/beta") return true;
  try {
    const parsed = new URL(url, "https://electrascan.local");
    return parsed.origin === "https://electrascan.local" && parsed.pathname.startsWith("/api/beta/");
  } catch {
    return false;
  }
}

export function installBetaAuthFetch(token: string) {
  if (typeof window === "undefined") return;
  accessToken = token;
  if (installed) return;
  installed = true;
  originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input);
    if (!isBetaApi(url) || !accessToken) {
      return originalFetch!(input, init);
    }
    const headers = new Headers(
      init?.headers ?? (typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined),
    );
    if (!headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }
    const target = typeof input === "string" && input.startsWith("/")
      ? new URL(input, window.location.origin).toString()
      : input;
    return originalFetch!(target, { ...init, headers });
  };
}

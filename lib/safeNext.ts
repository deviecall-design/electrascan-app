/**
 * Same-origin path to return to after sign-in.
 * Rejects absolute URLs, protocol-relative URLs, and backslash tricks
 * so a `next` query cannot become an open redirect.
 */
const FALLBACK = "/dashboard";

export function safeNextPath(raw: string | null | undefined, fallback = FALLBACK): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  if (/[\u0000-\u001F\u007F]/.test(value)) return fallback;
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return fallback;
  }
  if (!decoded.startsWith("/") || decoded.startsWith("//") || decoded.includes("\\") || decoded.includes("://")) {
    return fallback;
  }

  let url: URL;
  try {
    url = new URL(value, "https://electrascan.local");
  } catch {
    return fallback;
  }
  if (url.origin !== "https://electrascan.local") return fallback;
  if (url.username || url.password) return fallback;
  const path = `${url.pathname}${url.search}${url.hash}`;
  if (!path.startsWith("/") || path.startsWith("//")) return fallback;
  if (url.pathname === "/login" || url.pathname.startsWith("/login/")) return fallback;
  return path;
}

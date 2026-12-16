import { authCallbackHref } from "./captureAuthHref";

/** Shown when a reset link is expired, reused, or otherwise rejected. */
export const EXPIRED_RESET_LINK =
  "That reset link has expired or was already used. Enter your email to send a new one.";

const OTHER_LINK_ERROR = "That link did not work. Enter your email to send a new one.";

export type AuthCallback = {
  recovery: boolean;
  error: string | null;
};

const EMPTY: AuthCallback = { recovery: false, error: null };

let latched: AuthCallback = EMPTY;
let seeded = false;

function callbackError(params: URLSearchParams): string | null {
  const error = params.get("error");
  const errorCode = params.get("error_code");
  if (!error && !errorCode) return null;
  const description = params.get("error_description") || "";
  if (
    errorCode === "otp_expired" ||
    error === "access_denied" ||
    /expir|invalid|already/i.test(description)
  ) {
    return EXPIRED_RESET_LINK;
  }
  return OTHER_LINK_ERROR;
}

/** Read recovery and auth-error params from a full URL, hash, or query string. */
export function parseAuthCallback(href: string | null | undefined): AuthCallback {
  if (!href) return EMPTY;
  let url: URL;
  try {
    url = new URL(href, "http://localhost");
  } catch {
    return EMPTY;
  }
  const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
  const hashParams = new URLSearchParams(hash);
  const error = callbackError(hashParams) ?? callbackError(url.searchParams);
  const type = hashParams.get("type") || url.searchParams.get("type");
  const mode = url.searchParams.get("mode") || hashParams.get("mode");
  const code = url.searchParams.get("code") || hashParams.get("code");
  const recovery = !error && (type === "recovery" || (mode === "recovery" && Boolean(code)));
  return { recovery, error };
}

function seedEarlyHref() {
  if (seeded) return;
  seeded = true;
  const early = parseAuthCallback(authCallbackHref);
  if (early.recovery || early.error) latched = early;
}

/**
 * Synchronous read of the current URL, falling back to the href captured
 * before Supabase strips it. A positive result stays latched so a second
 * mount (React Strict Mode) still sees recovery after the hash is gone.
 */
export function readAuthCallback(): AuthCallback {
  if (typeof window === "undefined") return { ...latched };
  seedEarlyHref();
  const live = parseAuthCallback(window.location.href);
  if (live.recovery || live.error) latched = live;
  return { ...latched };
}

export function latchPasswordRecovery() {
  latched = { recovery: true, error: null };
}

export function clearLatchedRecovery() {
  latched = { ...latched, recovery: false };
}

export function clearLatchedRecoveryError() {
  latched = { ...latched, error: null };
}

export function resetAuthCallbackLatch() {
  latched = EMPTY;
  seeded = false;
}

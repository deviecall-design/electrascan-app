/**
 * Runtime switch for the Vesh beta.
 *
 * Login stays required either way. While this is true, a signed-in session
 * reads and writes through /api/beta/* with the service role. Signed-out
 * visitors are sent to /login and those routes return 401.
 *
 * The source of truth is GET /api/config (AUTH_DISABLED on the server).
 * Unset means beta on. Tests stay on the signed-in Supabase path.
 */

let resolved = false;
let disabled = false;

export function authIsDisabled(): boolean {
  return disabled;
}

export async function loadAuthMode(): Promise<boolean> {
  if (resolved) return disabled;
  if (import.meta.env.MODE === "test") {
    resolved = true;
    disabled = false;
    return false;
  }
  try {
    const res = await fetch("/api/config");
    if (res.ok) {
      const json = await res.json();
      disabled = json?.authDisabled !== false;
    } else {
      disabled = true;
    }
  } catch {
    disabled = true;
  }
  resolved = true;
  return disabled;
}

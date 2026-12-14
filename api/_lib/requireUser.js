/**
 * Confirms the caller has a Supabase session.
 * The beta data routes use the service role after this check. A missing or
 * rejected session is 401 and does not touch saved rows.
 *
 * Vitest may pass `Bearer signed-in-test-token`. That shortcut exists only
 * when both VITEST and NODE_ENV=test are set, which the Vercel runtime is not.
 */

const TEST_TOKEN = "signed-in-test-token";

const SUPABASE_URL = (
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  "https://zxeznkuodpseijkvjwxa.supabase.co"
).replace(/\/$/, "");

// Same publishable default as api/detect.js, used only to call Auth.
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  "sb_publishable_G18eiBCQd7apcIbTx4275Q_Kkbx8nFk";

export function authorizationHeader(req) {
  const raw = req?.headers?.authorization ?? req?.headers?.Authorization ?? "";
  return Array.isArray(raw) ? String(raw[0] || "") : String(raw || "");
}

function bearerToken(header) {
  if (!header.startsWith("Bearer ")) return "";
  return header.slice("Bearer ".length).trim();
}

function testUser(token) {
  if (process.env.VITEST !== "true" || process.env.NODE_ENV !== "test") return null;
  if (token !== TEST_TOKEN) return null;
  return { id: "user-1" };
}

export async function verifySupabaseUser(header) {
  const token = bearerToken(header);
  if (!token) return null;
  const seeded = testUser(token);
  if (seeded) return seeded;

  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
      },
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const user = await res.json().catch(() => null);
  if (!user || typeof user.id !== "string" || !user.id) return null;
  return { id: user.id };
}

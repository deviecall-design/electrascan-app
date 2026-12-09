/**
 * When the in-app assistant is allowed to run.
 *
 * Production stays off until AI_GATEWAY_API_KEY or ASSISTANT_ENABLED is set.
 * Local dev and vitest can use the deterministic mock without a key.
 * ASSISTANT_ENABLED=false always wins, including when a key is present.
 */

export const DEFAULT_ASSISTANT_MODEL = "google/gemini-2.5-flash-lite";
export const ASSISTANT_MAX_STEPS = 4;
export const ASSISTANT_MAX_OUTPUT_TOKENS = 500;
export const ASSISTANT_RATE_LIMIT = 20;
export const ASSISTANT_RATE_WINDOW_MS = 10 * 60 * 1000;

function flag(env) {
  return String(env.ASSISTANT_ENABLED ?? "").trim().toLowerCase();
}

export function resolveAssistantMode(env = process.env) {
  const value = flag(env);
  if (value === "0" || value === "false" || value === "off" || value === "no") return "off";
  const key = String(env.AI_GATEWAY_API_KEY ?? "").trim();
  if (key) return "live";
  if (value === "1" || value === "true" || value === "on" || value === "yes" || value === "mock") {
    return "mock";
  }
  const vercel = String(env.VERCEL_ENV ?? "").trim();
  const nodeEnv = String(env.NODE_ENV ?? "").trim();
  if (vercel === "production" || vercel === "preview") return "off";
  if (nodeEnv === "production") return "off";
  if (nodeEnv === "development" || nodeEnv === "test" || env.VITEST) return "mock";
  return "off";
}

/** Fictional corpus for screenshots and local mock runs. Never in production. */
export function fixtureEnabled(env = process.env) {
  if (String(env.VERCEL_ENV ?? "").trim() === "production") return false;
  return String(env.ASSISTANT_FIXTURE ?? "").trim() === "1";
}

export function assistantModelId(env = process.env) {
  const chosen = String(env.AI_GATEWAY_MODEL ?? "").trim();
  return chosen || DEFAULT_ASSISTANT_MODEL;
}

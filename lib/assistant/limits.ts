import { ASSISTANT_RATE_LIMIT, ASSISTANT_RATE_WINDOW_MS } from "../../api/_lib/assistantMode.js";

const buckets = new Map<string, number[]>();

export function consumeAssistantTurn(
  actorId: string,
  now = Date.now(),
  limit = ASSISTANT_RATE_LIMIT,
  windowMs = ASSISTANT_RATE_WINDOW_MS,
): { ok: true } | { ok: false; retryAfter: number } {
  const id = String(actorId || "unknown").slice(0, 120);
  const stamps = buckets.get(id) || [];
  const fresh = stamps.filter(time => now - time < windowMs);
  if (fresh.length >= limit) {
    buckets.set(id, fresh);
    const retryAfter = Math.max(1, Math.ceil((fresh[0] + windowMs - now) / 1000));
    return { ok: false, retryAfter };
  }
  fresh.push(now);
  buckets.set(id, fresh);
  return { ok: true };
}

export function resetAssistantLimits(): void {
  buckets.clear();
}

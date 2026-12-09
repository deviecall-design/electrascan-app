/**
 * POST /api/assistant
 *
 * ElectraScan is a Vite app, so this Vercel function is the route handler
 * (the Next.js equivalent would be app/api/assistant/route.ts).
 * It streams a UI message response from the AI SDK.
 * Tools are read-only and bound to the caller's workspace. The body cannot choose a workspace.
 *
 * Off unless AI_GATEWAY_API_KEY or ASSISTANT_ENABLED is set.
 * With no key, local dev and tests use the mock model.
 */

import { isAuthDisabled } from "./_lib/authMode.js";
import { assistantModelId, fixtureEnabled, resolveAssistantMode } from "./_lib/assistantMode.js";
import { clientIp } from "./_lib/rateLimit.js";
import { VESH_TENANT_ID } from "./_lib/veshAdmin.js";
import { FIXTURE_JOB_REF, fixtureCorpus } from "../lib/assistant/fixture";
import { loadCorpus } from "../lib/assistant/loadCorpus";
import { consumeAssistantTurn } from "../lib/assistant/limits";
import { runAssistant } from "../lib/assistant/run";
import type { UIMessage } from "ai";

export const maxDuration = 30;

const SUPABASE_URL = process.env.SUPABASE_URL || "https://zxeznkuodpseijkvjwxa.supabase.co";
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY || "sb_publishable_G18eiBCQd7apcIbTx4275Q_Kkbx8nFk";

const MAX_MESSAGES = 8;
const MAX_CHARS = 1000;

type Actor = { workspaceId: string; userId: string };

function header(req: { headers?: Record<string, string | string[] | undefined> }, name: string): string {
  const value = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] || "";
  return value || "";
}

async function verifyCaller(auth: string) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: auth, apikey: SUPABASE_ANON_KEY },
  });
  if (!res.ok) return null;
  const user = await res.json();
  return user && user.id ? user as { id: string } : null;
}

async function membershipTenant(userId: string, auth: string): Promise<string | null> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/tenant_memberships?user_id=eq.${encodeURIComponent(userId)}&select=tenant_id&limit=1`,
    { headers: { Authorization: auth, apikey: SUPABASE_ANON_KEY } },
  );
  if (!res.ok) return null;
  const rows = await res.json();
  const tenantId = Array.isArray(rows) ? rows[0]?.tenant_id : null;
  return typeof tenantId === "string" && tenantId ? tenantId : null;
}

async function resolveActor(req: { headers?: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }): Promise<Actor | { error: string; status: number }> {
  if (isAuthDisabled()) {
    return { workspaceId: VESH_TENANT_ID, userId: `beta:${clientIp(req)}` };
  }
  const auth = header(req, "authorization");
  if (!auth.startsWith("Bearer ")) return { error: "Sign in before asking.", status: 401 };
  const caller = await verifyCaller(auth);
  if (!caller) return { error: "Session expired or invalid. Sign in again.", status: 401 };
  const workspaceId = await membershipTenant(caller.id, auth);
  if (!workspaceId) return { error: "This account is not in a workspace.", status: 403 };
  return { workspaceId, userId: caller.id };
}

function readMessages(body: { messages?: UIMessage[] }): UIMessage[] | { error: string } {
  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return { error: messages && messages.length > MAX_MESSAGES ? "Start a new question. This chat is too long." : "Ask a question first." };
  }
  for (const message of messages) {
    if (!message || (message.role !== "user" && message.role !== "assistant")) return { error: "That question could not be read." };
    const text = (message.parts || []).filter(part => part.type === "text").map(part => part.text).join("");
    if (text.length > MAX_CHARS) return { error: "That question is too long." };
  }
  const latest = [...messages].reverse().find(message => message.role === "user");
  const asked = (latest?.parts || []).some(part => part.type === "text" && part.text.trim());
  if (!asked) return { error: "Ask a question first." };
  return messages;
}

function readJobRef(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const ref = value.trim().slice(0, 80);
  if (!ref || /[\n\r]/.test(ref)) return null;
  return ref;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const mode = resolveAssistantMode(process.env);
  if (mode === "off") {
    res.status(404).json({ error: "Assistant is off." });
    return;
  }

  const actor = await resolveActor(req);
  if ("error" in actor) {
    res.status(actor.status).json({ error: actor.error });
    return;
  }

  const limit = consumeAssistantTurn(actor.userId);
  if (limit.ok === false) {
    res.setHeader("Retry-After", String(limit.retryAfter));
    res.status(429).json({ error: "Too many questions. Wait a moment and try again." });
    return;
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const messages = readMessages(body);
  if ("error" in messages) {
    res.status(400).json({ error: messages.error });
    return;
  }

  const useFixture = fixtureEnabled(process.env) && actor.workspaceId === VESH_TENANT_ID;
  let corpus;
  if (useFixture) {
    corpus = fixtureCorpus();
  } else {
    const loaded = await loadCorpus(actor.workspaceId);
    if (loaded.ok === false) {
      res.status(503).json({ error: loaded.error });
      return;
    }
    corpus = loaded.corpus;
  }

  const requestedJob = readJobRef(body.jobRef);
  const jobRef = requestedJob || (useFixture ? FIXTURE_JOB_REF : null);

  try {
    const result = await runAssistant({
      mode,
      modelId: assistantModelId(process.env),
      messages,
      corpus,
      jobRef,
    });
    await result.pipeUIMessageStreamToResponse(res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The assistant could not answer.";
    if (!res.headersSent && !res.writableFinished) {
      res.status(502).json({ error: message.slice(0, 180) });
    }
  }
}

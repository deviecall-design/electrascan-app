/**
 * Supabase data service — typed fetch/insert functions for ElectraScan tables.
 * Each function returns `{ data, error }`. Screens show an empty state when
 * the list is empty or the query fails. They do not invent sample jobs.
 */

import { supabase } from "./supabaseClient";
import { authIsDisabled } from "../lib/authMode";
import { milestoneClaimPatch, progressClaimInsert } from "../lib/milestoneClaimWrite";
import { getCurrentTenantId, rememberTenantId, VESH_TENANT_ID } from "../lib/tenants";
import {
  quotedTotalIncGst,
  WIN_RATE_LOOKBACK_DAYS,
} from "../lib/estimateMoney";
import {
  isMissingSymbolCountTable,
  persistSymbolCounts,
  type SymbolCountRow,
} from "../lib/symbolReferenceCache";

// ─── Row types (mirror the SQL schema) ──────────────────────────────────
export interface EstimateRow {
  id: string;
  ref: string;
  reference: string | null;
  client: string;
  value: number;
  status: "draft" | "sent" | "viewed" | "approved";
  days_since_sent: number;
  project_name: string | null;
  drawing_file: string | null;
  margin_pct: number;
  subtotal: number;
  line_items: any[];
  created_at: string;
}

export interface ScanRow {
  id: string;
  file_name: string;
  client: string | null;
  stage: string;
  items_detected: number;
  progress: number;
  estimate_ref: string | null;
  detected_items: any[];
  risk_flags: any[];
  started_at: string;
  completed_at: string | null;
}

export interface RateRow {
  id: string;
  code: string;
  category: string;
  description: string;
  unit: string;
  rate: number;
  labour: number;
  is_custom: boolean;
  synced_at: string;
}

export interface CompanyProfileRow {
  id: string;
  owner_id: string;
  company_name: string;
  abn: string | null;
  logo_url: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Fetch functions ────────────────────────────────────────────────────

async function betaAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

async function betaJson(path: string, init?: RequestInit) {
  let res: Response;
  try {
    const authHeaders = await betaAuthHeaders();
    res = await fetch(path, {
      ...init,
      headers: {
        ...authHeaders,
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers || {}),
      },
    });
  } catch {
    return { data: null, error: { message: "Could not reach saved data." } };
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = typeof json?.error === "string" ? json.error : `Request failed (${res.status})`;
    return { data: null, error: { message } };
  }
  return { data: json.data ?? null, error: null };
}

export async function fetchEstimates() {
  if (authIsDisabled()) return betaJson("/api/beta/estimates");
  return supabase
    .from("estimates")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);
}

export async function fetchScans() {
  if (authIsDisabled()) return betaJson("/api/beta/scans");
  return supabase
    .from("scans")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(50);
}

export async function fetchScanById(id: string) {
  if (authIsDisabled()) return betaJson(`/api/beta/scans?id=${encodeURIComponent(id)}`);
  return supabase
    .from("scans")
    .select("*")
    .eq("id", id)
    .single();
}

export async function fetchEstimateByRef(ref: string) {
  return supabase
    .from("estimates")
    .select("*")
    .eq("reference", ref)
    .single();
}

export async function fetchMilestoneClaimsForProject(projectId: string) {
  if (authIsDisabled()) return betaJson(`/api/beta/records?kind=claims&project=${encodeURIComponent(projectId)}`);
  const result = await supabase
    .from("milestone_claims")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });
  if (result.error && /project_id/i.test(result.error.message || "")) {
    return { data: [], error: { message: "Apply migration 20261108040000_milestone_claims_project_id.sql before reading claims." } };
  }
  return result;
}

export async function fetchRateLibrary() {
  if (authIsDisabled()) return betaJson("/api/beta/rates");
  return supabase
    .from("rate_library")
    .select("*")
    .order("code", { ascending: true })
    .limit(500);
}

// ─── Insert functions ───────────────────────────────────────────────────

export async function insertEstimate(row: Omit<EstimateRow, "id" | "created_at">) {
  if (authIsDisabled()) {
    return betaJson("/api/beta/estimates", { method: "POST", body: JSON.stringify(row) });
  }
  const tenantId = await tenantForWrite();
  if (!tenantId) return { data: null, error: NO_WORKSPACE };
  return supabase
    .from("estimates")
    .insert([{ ...row, tenant_id: tenantId }])
    .select()
    .single();
}

const NO_WORKSPACE = { message: "Sign in to open a workspace before saving." };

/**
 * Join an invited tenant, or open a private showcase workspace.
 * Does not attach the caller to Vesh unless their email is on tenant_invites.
 */
export async function provisionWorkspace() {
  if (authIsDisabled()) {
    rememberTenantId(VESH_TENANT_ID);
    return { ok: true as const, tenantId: VESH_TENANT_ID };
  }
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) return { ok: false as const, error: "Not signed in" };
  const { data, error } = await supabase.rpc("provision_workspace");
  if (error) return { ok: false as const, error: error.message };
  const tenantId = (data as string | null) ?? null;
  rememberTenantId(tenantId);
  return { ok: true as const, tenantId };
}

/** Workspace for a claim write, plus the signed-in user for the audit column. */
export async function claimWriteContext(): Promise<{ tenantId: string; ownerId: string | null } | { tenantId: null; ownerId: null; error: string }> {
  let ownerId: string | null = null;
  try {
    const { data } = await supabase.auth.getUser();
    ownerId = data?.user?.id ?? null;
  } catch {
    ownerId = null;
  }
  const tenantId = await tenantForWrite();
  if (!tenantId) return { tenantId: null, ownerId: null, error: NO_WORKSPACE.message };
  return { tenantId, ownerId };
}

async function tenantForWrite(): Promise<string | null> {
  const existing = await getCurrentTenantId();
  if (existing) return existing;
  const provisioned = await provisionWorkspace();
  if (provisioned.ok && provisioned.tenantId) return provisioned.tenantId;
  return getCurrentTenantId();
}

async function loadLegendLibrary(_tenantId: string): Promise<unknown[]> {
  const result = await supabase.from("legend_library").select("*").order("id", { ascending: true }).limit(2000);
  if (result.error) {
    if (isMissingSymbolCountTable(result.error.message || "")) return [];
    throw new Error(result.error.message);
  }
  return result.data ?? [];
}

async function writeSymbolCountRows(rows: SymbolCountRow[]) {
  const { error } = await supabase
    .from("scan_symbol_counts")
    .upsert(rows, { onConflict: "scan_id,symbol_key" });
  if (!error) return { ok: true as const };
  const message = `${error.message || ""} ${error.code || ""}`;
  return { ok: false as const, missingTable: isMissingSymbolCountTable(message), error: message };
}

function scheduleSymbolCounts(
  saved: { data: { id?: string; tenant_id?: string | null; estimate_ref?: string | null; file_name?: string | null } | null; error: unknown },
  detectedItems: unknown,
  tenantFallback?: string | null,
) {
  if (authIsDisabled() || detectedItems === undefined) return;
  void (async () => {
    const row = saved.data;
    if (saved.error || !row?.id) return;
    const tenantId = row.tenant_id || tenantFallback || await getCurrentTenantId();
    if (!tenantId) return;
    await persistSymbolCounts({
      tenantId,
      scanId: row.id,
      estimateRef: row.estimate_ref ?? null,
      drawingFile: row.file_name ?? null,
      detectedItems,
      loadLegend: loadLegendLibrary,
      writeRows: writeSymbolCountRows,
    });
  })().catch(() => {});
}

export async function insertScan(row: Partial<ScanRow> & Pick<ScanRow, "file_name">) {
  if (authIsDisabled()) {
    return betaJson("/api/beta/scans", {
      method: "POST",
      body: JSON.stringify({
        file_name: row.file_name,
        client: row.client ?? null,
        stage: row.stage ?? "review",
        items_detected: row.items_detected ?? 0,
        progress: row.progress ?? 0,
        detected_items: row.detected_items ?? [],
        risk_flags: row.risk_flags ?? [],
        estimate_ref: row.estimate_ref ?? null,
      }),
    });
  }
  const tenantId = await tenantForWrite();
  if (!tenantId) return { data: null, error: NO_WORKSPACE };
  const saved = await supabase
    .from("scans")
    .insert([{
      file_name: row.file_name,
      client: row.client ?? null,
      stage: row.stage ?? "review",
      items_detected: row.items_detected ?? 0,
      progress: row.progress ?? 0,
      detected_items: row.detected_items ?? [],
      risk_flags: row.risk_flags ?? [],
      estimate_ref: row.estimate_ref ?? null,
      tenant_id: tenantId,
    }])
    .select()
    .single();
  scheduleSymbolCounts(saved, row.detected_items ?? [], tenantId);
  return saved;
}

export async function updateScan(id: string, updates: Partial<ScanRow>) {
  if (authIsDisabled()) {
    return betaJson(`/api/beta/scans?id=${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });
  }
  const saved = await supabase.from("scans").update(updates).eq("id", id).select().single();
  if (updates.detected_items !== undefined) scheduleSymbolCounts(saved, updates.detected_items);
  return saved;
}

export async function upsertRate(row: Omit<RateRow, "id" | "synced_at">) {
  if (authIsDisabled()) {
    return betaJson("/api/beta/rates", { method: "POST", body: JSON.stringify(row) });
  }
  const tenantId = await tenantForWrite();
  if (!tenantId) return { data: null, error: NO_WORKSPACE };
  return supabase
    .from("rate_library")
    .upsert([{ ...row, tenant_id: tenantId }], { onConflict: "code,owner_id" })
    .select()
    .single();
}

export async function deleteRate(id: string) {
  if (authIsDisabled()) {
    return betaJson(`/api/beta/rates?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  }
  return supabase.from("rate_library").delete().eq("id", id);
}

// ─── Company profile ────────────────────────────────────────────────────

export type CompanyProfileInput = Pick<
  CompanyProfileRow,
  "company_name" | "abn" | "logo_url" | "address" | "phone" | "email"
>;

export async function fetchCompanyProfile() {
  // RLS scopes the row to the signed-in user; maybeSingle() returns null
  // (rather than an error) when no profile exists yet for fresh tenants.
  return supabase.from("company_profile").select("*").maybeSingle();
}

export async function upsertCompanyProfile(input: CompanyProfileInput) {
  const { data: userResult } = await supabase.auth.getUser();
  const ownerId = userResult?.user?.id;
  const row = ownerId ? { owner_id: ownerId, ...input } : input;
  return supabase
    .from("company_profile")
    .upsert([row], { onConflict: "owner_id" })
    .select()
    .single();
}

// ─── Dashboard KPI queries ──────────────────────────────────────────────
//
// Each KPI returns `{ value: T | null, error: any }`. A null value (rather
// than 0) signals the caller to render "—" instead of a falsy number, so
// fresh tenants don't see misleading zeroes.
//
// Auth filtering: all KPI queries filter by the signed-in user's uid
// (owner_id = auth.uid()). This is necessary for RLS enforcement and is
// the correct filter for the beta single-tenant phase — tenant_id may not
// be populated for all rows yet. If no user session exists the query
// resolves to null (renders "—") rather than erroring.
//
// The schema uses status values: 'draft' | 'sent' | 'viewed' | 'approved'.
// Win rate is approved / (approved + rejected + lost) over the last 90 days.
// Sent and viewed jobs are still pending — they are not counted as losses.

export interface KpiResult<T> {
  value: T | null;
  error: any;
}

/** Returns the current authenticated user's id, or null if not signed in. */
async function getAuthUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data?.user?.id ?? null;
}

export async function fetchEstimatesThisMonth(): Promise<KpiResult<number>> {
  const uid = await getAuthUserId();
  if (!uid) return { value: null, error: "not_authenticated" };
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const { count, error } = await supabase
    .from("estimates")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", uid)
    .gte("created_at", start.toISOString());
  return { value: error ? null : (count ?? 0), error };
}

export async function fetchPendingValue(): Promise<KpiResult<number>> {
  const uid = await getAuthUserId();
  if (!uid) return { value: null, error: "not_authenticated" };
  const { data, error } = await supabase
    .from("estimates")
    .select("value, subtotal, margin_pct, status")
    .eq("owner_id", uid)
    .in("status", ["sent", "viewed"]);
  if (error || !data) return { value: null, error };
  const total = data.reduce((s, r: any) => s + quotedTotalIncGst(r), 0);
  return { value: total, error: null };
}

export async function fetchWinRate(): Promise<KpiResult<number>> {
  const uid = await getAuthUserId();
  if (!uid) return { value: null, error: "not_authenticated" };
  const since = new Date();
  since.setDate(since.getDate() - WIN_RATE_LOOKBACK_DAYS);
  const { data, error } = await supabase
    .from("estimates")
    .select("status, created_at")
    .eq("owner_id", uid)
    .gte("created_at", since.toISOString())
    .in("status", ["approved", "rejected", "lost"]);
  if (error || !data || data.length === 0) return { value: null, error };
  const won = data.filter((r: any) => r.status === "approved").length;
  const decided = data.length;
  if (decided === 0) return { value: null, error: null };
  return { value: Math.round((won / decided) * 100), error: null };
}

export async function fetchAvgScanToQuote(): Promise<KpiResult<number>> {
  // Returns the average time in milliseconds between a scan starting and
  // the linked estimate being created. Scans link to estimates via
  // scans.estimate_ref → estimates.ref.
  const uid = await getAuthUserId();
  if (!uid) return { value: null, error: "not_authenticated" };

  const { data: scans, error: scansErr } = await supabase
    .from("scans")
    .select("estimate_ref, started_at")
    .eq("owner_id", uid)
    .not("estimate_ref", "is", null);
  if (scansErr || !scans || scans.length === 0) return { value: null, error: scansErr };

  const refs = Array.from(new Set(scans.map((s: any) => s.estimate_ref).filter(Boolean)));
  if (refs.length === 0) return { value: null, error: null };

  const { data: estimates, error: estErr } = await supabase
    .from("estimates")
    .select("ref, reference, created_at")
    .eq("owner_id", uid)
    .in("ref", refs);
  const { data: byReference } = await supabase
    .from("estimates")
    .select("ref, reference, created_at")
    .eq("owner_id", uid)
    .in("reference", refs);
  const rows = [...(estimates ?? []), ...(byReference ?? [])];
  if (estErr || rows.length === 0) return { value: null, error: estErr };

  const refToEstCreated = new Map<string, string>();
  rows.forEach((e: any) => {
    if (e.created_at && e.ref) refToEstCreated.set(e.ref, e.created_at);
    if (e.created_at && e.reference) refToEstCreated.set(e.reference, e.created_at);
  });

  const deltas: number[] = [];
  scans.forEach((s: any) => {
    const estCreated = refToEstCreated.get(s.estimate_ref);
    if (estCreated && s.started_at) {
      const delta = new Date(estCreated).getTime() - new Date(s.started_at).getTime();
      if (delta > 0) deltas.push(delta);
    }
  });

  if (deltas.length === 0) return { value: null, error: null };
  const avgMs = deltas.reduce((a, b) => a + b, 0) / deltas.length;
  return { value: avgMs, error: null };
}

/**
 * Format an avg-scan-to-quote duration (ms) as "Xh" or "Xd".
 * Returns "—" for null/invalid input so callers can pass through.
 */
export function formatScanToQuote(ms: number | null): string {
  if (ms == null || !isFinite(ms) || ms <= 0) return "—";
  const hours = ms / (1000 * 60 * 60);
  if (hours < 24) return `${Math.max(1, Math.round(hours))}h`;
  const days = hours / 24;
  return `${Math.max(1, Math.round(days))}d`;
}

// ─── Milestone claims ────────────────────────────────────────────────────
//
// milestone_claims records a Submit Claim only after the insert succeeds.
// Callers must leave the milestone unchanged when `ok` is false. A draft
// invoice reference is allocated only for a row that was actually written.
//
// Table schema (run via migrations):
//   id uuid PK, project_id text, milestone_id text,
//   amount numeric, inv_ref text, status text,
//   created_by uuid, created_at timestamptz,
//   tenant_id uuid, owner_id uuid

export interface MilestoneClaimRow {
  id?: string;
  project_id: string;
  milestone_id: string;
  milestone_label: string;
  amount: number;
  inv_ref: string;
  status: string;
  created_at?: string;
}

/**
 * Submit a milestone claim. Creates a draft record in milestone_claims
 * and returns the generated invoice reference.
 *
 * Does NOT auto-send to builder or approve the invoice. Status = "draft".
 * Finance team is notified in-app; they review and approve in MYOB.
 */
export async function submitMilestoneClaim(
  projectId: string,
  milestoneId: string,
  milestoneLabel: string,
  amount: number,
): Promise<{ ok: boolean; invRef: string | null; error: { message: string } | null }> {
  const actor = await claimWriteContext();
  if (!actor.tenantId) {
    return { ok: false, invRef: null, error: { message: actor.error } };
  }
  if (!actor.ownerId) {
    return { ok: false, invRef: null, error: { message: "Sign in before submitting a claim." } };
  }

  const year = new Date().getFullYear();
  const seq = String(Math.floor(Math.random() * 900) + 100);
  const invRef = `INV-${year}-${seq}`;

  const { error } = await supabase
    .from("milestone_claims")
    .insert([progressClaimInsert({
      projectId,
      milestoneId,
      milestoneLabel,
      amount,
      invRef,
      status: "draft",
      tenantId: actor.tenantId,
      ownerId: actor.ownerId,
    })]);

  if (error) {
    console.warn("[ElectraScan] milestone_claims insert failed:", error.message);
    return { ok: false, invRef: null, error: { message: error.message } };
  }

  return { ok: true, invRef, error: null };
}

/** Status changes (invoiced, received, and the rest) stay inside the caller's tenant. */
export async function updateMilestoneClaim(
  id: string,
  patch: { status: string; invRef?: string | null },
): Promise<{ ok: boolean; error: { message: string } | null }> {
  const actor = await claimWriteContext();
  if (!actor.tenantId) return { ok: false, error: { message: actor.error } };
  const { error } = await supabase
    .from("milestone_claims")
    .update(milestoneClaimPatch({
      status: patch.status,
      invRef: patch.invRef,
      tenantId: actor.tenantId,
      ownerId: actor.ownerId,
    }))
    .eq("id", id)
    .eq("tenant_id", actor.tenantId);
  if (error) return { ok: false, error: { message: error.message } };
  return { ok: true, error: null };
}

export async function deleteMilestoneClaim(id: string): Promise<{ ok: boolean; error: { message: string } | null }> {
  const actor = await claimWriteContext();
  if (!actor.tenantId) return { ok: false, error: { message: actor.error } };
  const { error } = await supabase
    .from("milestone_claims")
    .delete()
    .eq("id", id)
    .eq("tenant_id", actor.tenantId);
  if (error) return { ok: false, error: { message: error.message } };
  return { ok: true, error: null };
}

export interface TenantInvite {
  id: string;
  email: string;
  role: "owner" | "member" | "director" | "office_admin";
  created_at?: string;
}

/** Membership of the signed-in user. RLS limits this to their own rows. */
export async function fetchMyMembership() {
  const { data: userResult } = await supabase.auth.getUser();
  const userId = userResult?.user?.id;
  if (!userId) return { data: null, error: { message: "Not signed in" } };
  return supabase
    .from("tenant_memberships")
    .select("tenant_id, role")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
}

/** Invites for the caller's tenant. Only an owner can read this list. */
export async function fetchTenantInvites() {
  return supabase
    .from("tenant_invites")
    .select("id, email, role, created_at")
    .order("created_at", { ascending: false });
}

export async function createTenantInvite(email: string, role: "owner" | "member" | "director" | "office_admin") {
  const tenantId = await tenantForWrite();
  if (!tenantId) return { data: null, error: NO_WORKSPACE };
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes("@")) {
    return { data: null, error: { message: "Enter a full email address." } };
  }
  return supabase
    .from("tenant_invites")
    .insert([{ email: normalized, role, tenant_id: tenantId }])
    .select("id, email, role, created_at")
    .single();
}

export async function deleteTenantInvite(id: string) {
  return supabase.from("tenant_invites").delete().eq("id", id);
}

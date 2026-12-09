/**
 * Keep the plan PDF with the scan so Find all like this works after a reload.
 * The beta uploads through a signed URL. A signed-in member uploads into
 * their own tenant folder. If storage is not ready yet, the file stays in
 * memory for this visit and the takeoff asks for it again next time.
 */

import { authIsDisabled } from "../lib/authMode";
import { recallScanFile, rememberScanFile } from "../lib/scanRecord";
import { PLAN_BUCKET, planContentType, planExtension, planObjectPath } from "../api/_lib/planFiles.js";
import { supabase } from "./supabaseClient";

export async function storePlanFile(scanId: string, file: File): Promise<"stored" | "session"> {
  rememberScanFile(scanId, file);
  try {
    const stored = authIsDisabled()
      ? await storeWithBeta(scanId, file)
      : await storeWithSession(scanId, file);
    return stored ? "stored" : "session";
  } catch {
    return "session";
  }
}

export async function loadPlanFile(scanId: string, fallbackName?: string | null): Promise<File | null> {
  const cached = recallScanFile(scanId);
  if (cached) return cached;
  try {
    const file = authIsDisabled()
      ? await loadFromBeta(scanId, fallbackName)
      : await loadFromSession(scanId, fallbackName);
    if (file) rememberScanFile(scanId, file);
    return file;
  } catch {
    return null;
  }
}

async function storeWithBeta(scanId: string, file: File): Promise<boolean> {
  const prepared = await fetch(`/api/beta/plans?id=${encodeURIComponent(scanId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: file.name, byteLength: file.size }),
  });
  const json = await prepared.json().catch(() => ({}));
  if (!prepared.ok || !json?.signedUrl) return false;
  const body = new FormData();
  body.append("cacheControl", "3600");
  body.append("", file);
  const uploaded = await fetch(json.signedUrl, {
    method: "PUT",
    headers: { "x-upsert": "true" },
    body,
  });
  if (!uploaded.ok) return false;
  await fetch(`/api/beta/plans?id=${encodeURIComponent(scanId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commit: true, fileName: file.name }),
  }).catch(() => undefined);
  return true;
}

async function loadFromBeta(scanId: string, fallbackName?: string | null): Promise<File | null> {
  const res = await fetch(`/api/beta/plans?id=${encodeURIComponent(scanId)}`);
  if (!res.ok) return null;
  const json = await res.json().catch(() => ({}));
  if (!json?.url) return null;
  const fileRes = await fetch(json.url);
  if (!fileRes.ok) return null;
  const blob = await fileRes.blob();
  const name = String(json.fileName || fallbackName || "plan.pdf");
  return new File([blob], name, { type: json.contentType || blob.type || "application/pdf" });
}

async function sessionTenant(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user?.id;
  if (!userId) return null;
  const { data: membership } = await supabase
    .from("tenant_memberships")
    .select("tenant_id")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return membership?.tenant_id || null;
}

async function storeWithSession(scanId: string, file: File): Promise<boolean> {
  const tenantId = await sessionTenant();
  const objectPath = tenantId ? planObjectPath(tenantId, scanId, file.name) : null;
  if (!tenantId || !objectPath) return false;
  const extension = planExtension(file.name);
  const { error } = await supabase.storage.from(PLAN_BUCKET).upload(objectPath, file, {
    upsert: true,
    contentType: (extension && planContentType(extension)) || file.type || "application/pdf",
  });
  if (error) return false;
  await supabase.from("scans").update({ plan_storage_path: objectPath }).eq("id", scanId);
  return true;
}

async function loadFromSession(scanId: string, fallbackName?: string | null): Promise<File | null> {
  const tenantId = await sessionTenant();
  if (!tenantId) return null;
  const names = [fallbackName || "plan.pdf", "plan.pdf", "plan.png"];
  const seen = new Set<string>();
  for (const name of names) {
    const objectPath = planObjectPath(tenantId, scanId, name);
    if (!objectPath || seen.has(objectPath)) continue;
    seen.add(objectPath);
    const { data, error } = await supabase.storage.from(PLAN_BUCKET).download(objectPath);
    if (error || !data) continue;
    const extension = planExtension(objectPath) || "pdf";
    return new File([data], fallbackName || `plan.${extension}`, {
      type: data.type || planContentType(extension) || "application/pdf",
    });
  }
  return null;
}

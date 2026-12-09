/**
 * Tenant-scoped path for a plan PDF or PNG.
 * Keep this in sync with the plan-files bucket in
 * supabase/migrations/20261209120000_plan_files.sql.
 *
 * Path: {tenant_id}/{scan_id}.pdf
 * The service-role beta API and a signed-in member both use this shape.
 * A caller cannot choose another tenant's folder.
 */

export const PLAN_BUCKET = "plan-files";
export const PLAN_MAX_BYTES = 50 * 1024 * 1024;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isPlanUuid(value) {
  return typeof value === "string" && UUID_RE.test(value);
}

export function planExtension(fileName) {
  const base = String(fileName || "").trim().replace(/\\/g, "/").split("/").pop() || "";
  const lower = base.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".png")) return "png";
  return null;
}

export function planContentType(extension) {
  if (extension === "pdf") return "application/pdf";
  if (extension === "png") return "image/png";
  return null;
}

export function planObjectPath(tenantId, scanId, fileName) {
  const extension = planExtension(fileName);
  if (!extension || !isPlanUuid(tenantId) || !isPlanUuid(scanId)) return null;
  return `${tenantId}/${scanId}.${extension}`;
}

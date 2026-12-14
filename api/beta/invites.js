// Invite list for the open Vesh beta.
// The table comes from 20261209140000_workspace_invites.sql.
// Until that migration is applied, this route explains that and writes nothing.

import {
  firstRow,
  insertVesh,
  isUuid,
  readBody,
  readVesh,
  requireBeta,
  sendResult,
  deleteVesh,
} from "../_lib/veshAdmin.js";

const ROLES = new Set(["owner", "member", "director", "office_admin"]);

function missingTable(result) {
  const text = `${result?.error || ""} ${result?.bodyText || ""}`;
  return /does not exist|PGRST205|schema cache|tenant_invites/i.test(text) && /tenant_invites|relation|table/i.test(text);
}

function cleanEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  if (!email.includes("@") || email.length > 200) return "";
  return email;
}

export default async function handler(req, res) {
  if (!(await requireBeta(req, res))) return;

  if (req.method === "GET") {
    const result = await readVesh("tenant_invites", { order: "created_at.desc", limit: 100 });
    if (!result.ok && missingTable(result)) {
      res.status(200).json({ data: [], stored: "unavailable" });
      return;
    }
    sendResult(res, result, { data: Array.isArray(result.data) ? result.data : [] });
    return;
  }

  if (req.method === "POST") {
    const body = readBody(req);
    const email = cleanEmail(body.email);
    if (!email) {
      res.status(400).json({ error: "Enter a full email address." });
      return;
    }
    const role = ROLES.has(body.role) ? body.role : "member";
    const saved = await insertVesh("tenant_invites", { email, role });
    if (!saved.ok && missingTable(saved)) {
      res.status(503).json({
        error: "Apply migration 20261209140000_workspace_invites.sql before saving an invite.",
      });
      return;
    }
    if (!saved.ok && /tenant_invites_role_check|check constraint/i.test(`${saved.error} ${saved.bodyText}`)) {
      res.status(400).json({
        error: "That role is not available yet. Apply 20261204120000_count_approver_roles.sql and 20261209140000_workspace_invites.sql, then try again.",
      });
      return;
    }
    const row = firstRow(saved);
    if (!saved.ok || !row) {
      sendResult(res, saved.ok ? { ok: false, status: 502, error: "The invite was not saved." } : saved, { data: null });
      return;
    }
    sendResult(res, saved, { data: row });
    return;
  }

  if (req.method === "DELETE") {
    const id = new URL(req.url || "/", "http://localhost").searchParams.get("id") || "";
    if (!isUuid(id)) {
      res.status(400).json({ error: "An invite id is required." });
      return;
    }
    const saved = await deleteVesh("tenant_invites", id);
    if (!saved.ok && missingTable(saved)) {
      res.status(503).json({ error: "Invites are not in the database yet." });
      return;
    }
    sendResult(res, saved, { data: firstRow(saved) });
    return;
  }

  res.setHeader("Allow", "GET, POST, DELETE");
  res.status(405).json({ error: "Method not allowed" });
}

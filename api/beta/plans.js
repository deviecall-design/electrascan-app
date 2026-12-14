// Stores and reloads a plan PDF for a Vesh scan.
//
// The file goes straight to Storage on a short-lived signed URL so a
// large plan does not pass through this function. The object path is
// always {vesh tenant id}/{scan id}.pdf and is not taken from the client.
//
// Until migration 20261209120000_plan_files.sql is applied, prepare
// answers stored: "unavailable" and commit answers stored: "object"
// without failing the scan.

import {
  adminConfig,
  firstRow,
  isUuid,
  missingColumn,
  readVesh,
  requireBeta,
  updateVesh,
  VESH_TENANT_ID,
} from "../_lib/veshAdmin.js";
import {
  PLAN_BUCKET,
  PLAN_MAX_BYTES,
  planContentType,
  planExtension,
  planObjectPath,
} from "../_lib/planFiles.js";
import { clientIp, rateLimit } from "../_lib/rateLimit.js";

function fail(res, status, error) {
  res.status(status).json({ error });
}

function requestUrl(req) {
  try {
    return new URL(req.url || "/", "http://localhost");
  } catch {
    return null;
  }
}

function readJson(req) {
  if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) return req.body;
  if (typeof req.body === "string" && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {
      return null;
    }
  }
  return {};
}

function scrub(text, key) {
  const value = String(text || "");
  return key ? value.split(key).join("[redacted]") : value;
}

async function storageFetch(cfg, path, { method = "GET", body, headers } = {}) {
  let res;
  try {
    res = await fetch(`${cfg.url}/storage/v1${path}`, {
      method,
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        ...(headers || {}),
      },
      body,
    });
  } catch {
    return { ok: false, status: 502, data: null, text: "" };
  }
  const text = scrub(await res.text(), cfg.key);
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data, text };
}

function storageUnavailable(result) {
  const text = `${result.text || ""} ${result.data?.message || result.data?.error || ""}`;
  return result.status === 404 || /bucket not found|Bucket not found/i.test(text);
}

function signedUrl(cfg, relative) {
  const value = String(relative || "");
  if (!value) return "";
  if (value.startsWith("http")) return value;
  const suffix = value.startsWith("/") ? value : `/${value}`;
  return `${cfg.url}/storage/v1${suffix}`;
}

async function signUpload(cfg, objectPath) {
  const encoded = objectPath.split("/").map(encodeURIComponent).join("/");
  const result = await storageFetch(cfg, `/object/upload/sign/${PLAN_BUCKET}/${encoded}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-upsert": "true" },
    body: "{}",
  });
  if (storageUnavailable(result)) return { unavailable: true };
  if (!result.ok || !result.data?.url) return { error: "The plan could not be stored." };
  return { signedUrl: signedUrl(cfg, result.data.url) };
}

async function planExists(cfg, objectPath) {
  const slash = objectPath.lastIndexOf("/");
  const prefix = objectPath.slice(0, slash);
  const name = objectPath.slice(slash + 1);
  const result = await storageFetch(cfg, `/object/list/${PLAN_BUCKET}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefix, limit: 20, search: name }),
  });
  if (storageUnavailable(result) || !result.ok || !Array.isArray(result.data)) return false;
  return result.data.some(row => row && row.name === name);
}

async function signDownload(cfg, objectPath) {
  const encoded = objectPath.split("/").map(encodeURIComponent).join("/");
  const result = await storageFetch(cfg, `/object/sign/${PLAN_BUCKET}/${encoded}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 600 }),
  });
  if (!result.ok) return "";
  return signedUrl(cfg, result.data?.signedURL || result.data?.signedUrl);
}

function candidatePaths(row, scanId, fileName) {
  const paths = [];
  const stored = typeof row?.plan_storage_path === "string" ? row.plan_storage_path : "";
  if (stored.startsWith(`${VESH_TENANT_ID}/`) && !stored.includes("..")) paths.push(stored);
  const fromName = planObjectPath(VESH_TENANT_ID, scanId, fileName || row?.file_name || "");
  if (fromName) paths.push(fromName);
  for (const extension of ["pdf", "png"]) {
    const fallback = `${VESH_TENANT_ID}/${scanId}.${extension}`;
    if (!paths.includes(fallback)) paths.push(fallback);
  }
  return paths;
}

async function loadScan(scanId) {
  const result = await readVesh("scans", { filters: { id: `eq.${scanId}` }, limit: 1 });
  return { result, row: firstRow(result) };
}

async function handle(req, res) {
  if (!(await requireBeta(req, res))) return;
  const limit = rateLimit(`plan:${clientIp(req)}`, { limit: 30, windowMs: 10_000 });
  if (!limit.ok) {
    res.setHeader("Retry-After", String(limit.retryAfter));
    fail(res, 429, "Too many plan requests. Wait a moment and try again.");
    return;
  }

  const url = requestUrl(req);
  if (!url) {
    fail(res, 400, "That request URL is not valid.");
    return;
  }
  const scanId = url.searchParams.get("id") || "";
  if (!isUuid(scanId)) {
    fail(res, 400, "That scan id is not valid.");
    return;
  }

  const cfg = adminConfig();
  if (!cfg) {
    fail(res, 503, "Saved plans need SUPABASE_SERVICE_ROLE_KEY on the server.");
    return;
  }

  if (req.method === "GET") {
    const loaded = await loadScan(scanId);
    if (!loaded.result.ok) {
      fail(res, loaded.result.status === 503 ? 503 : 502, loaded.result.error || "Could not reach saved data.");
      return;
    }
    if (!loaded.row) {
      fail(res, 404, "Scan not found.");
      return;
    }
    for (const objectPath of candidatePaths(loaded.row, scanId, loaded.row.file_name)) {
      if (!(await planExists(cfg, objectPath))) continue;
      const downloadUrl = await signDownload(cfg, objectPath);
      if (!downloadUrl) continue;
      const extension = planExtension(objectPath) || "pdf";
      res.status(200).json({
        url: downloadUrl,
        path: objectPath,
        fileName: loaded.row.file_name || `plan.${extension}`,
        contentType: planContentType(extension),
      });
      return;
    }
    fail(res, 404, "This scan does not have the plan file stored yet.");
    return;
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    fail(res, 405, "Method not allowed");
    return;
  }

  const body = readJson(req);
  if (!body) {
    fail(res, 400, "Send plan details as JSON.");
    return;
  }
  const fileName = String(body.fileName || body.file_name || "");
  const extension = planExtension(fileName);
  if (!extension) {
    fail(res, 400, "Upload a PDF or PNG floor plan.");
    return;
  }
  const byteLength = Number(body.byteLength || 0);
  if (Number.isFinite(byteLength) && byteLength > PLAN_MAX_BYTES) {
    fail(res, 413, "This plan is larger than 50 MB.");
    return;
  }

  const loaded = await loadScan(scanId);
  if (!loaded.result.ok) {
    fail(res, loaded.result.status === 503 ? 503 : 502, loaded.result.error || "Could not reach saved data.");
    return;
  }
  if (!loaded.row) {
    fail(res, 404, "Scan not found.");
    return;
  }

  const objectPath = planObjectPath(VESH_TENANT_ID, scanId, fileName);
  if (!objectPath) {
    fail(res, 400, "Upload a PDF or PNG floor plan.");
    return;
  }

  if (body.commit) {
    const saved = await updateVesh("scans", scanId, { plan_storage_path: objectPath });
    if (!saved.ok && missingColumn(saved, "plan_storage_path")) {
      res.status(200).json({ stored: "object", path: objectPath });
      return;
    }
    if (!saved.ok) {
      fail(res, 502, "The plan was uploaded but the scan could not record it.");
      return;
    }
    res.status(200).json({ stored: "database", path: objectPath });
    return;
  }

  const signed = await signUpload(cfg, objectPath);
  if (signed.unavailable) {
    res.status(200).json({ stored: "unavailable" });
    return;
  }
  if (!signed.signedUrl) {
    fail(res, 502, signed.error || "The plan could not be stored.");
    return;
  }
  res.status(200).json({
    stored: "signed",
    signedUrl: signed.signedUrl,
    path: objectPath,
    contentType: planContentType(extension),
  });
}

export default async function handler(req, res) {
  try {
    await handle(req, res);
  } catch (err) {
    console.error("[ElectraScan] plans failed", err && err.message);
    if (res.headersSent || res.writableEnded) return;
    fail(res, 500, "The plan request failed. Try again.");
  }
}

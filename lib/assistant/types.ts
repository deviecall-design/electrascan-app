/**
 * Read-only records the assistant is allowed to see.
 * tenant_id is required for scoping. A null tenant_id is the Vesh beta
 * compatibility row and is visible only inside that workspace.
 */

export interface AssistantEstimate {
  tenant_id?: string | null;
  id?: string;
  reference?: string | null;
  ref?: string | null;
  client?: string | null;
  project_name?: string | null;
  drawing_file?: string | null;
  subtotal?: number | null;
  margin_pct?: number | null;
  value?: number | null;
  approval_status?: string | null;
  status?: string | null;
  scope_of_works?: unknown;
  line_items?: unknown;
}

export interface AssistantScan {
  tenant_id?: string | null;
  id?: string;
  estimate_ref?: string | null;
  file_name?: string | null;
  client?: string | null;
  detected_items?: unknown;
  revision_of?: string | null;
  started_at?: string | null;
}

export interface AssistantRate {
  tenant_id?: string | null;
  code: string;
  description: string;
  category?: string;
  unit?: string;
  rate: number;
  labour?: number;
}

export interface AssistantVariationRow {
  tenant_id?: string | null;
  id?: string;
  project_id?: string | null;
  label?: string | null;
  notes?: unknown;
  net_delta?: number | null;
}

export interface AssistantCorpus {
  workspaceId: string;
  estimates: AssistantEstimate[];
  scans: AssistantScan[];
  rates: AssistantRate[];
  variations: AssistantVariationRow[];
}

export interface AssistantSource {
  label: string;
  kind: "takeoff" | "quote" | "scope" | "variation" | "rate";
}

export interface AssistantToolResult {
  found: boolean;
  summary: string;
  source: AssistantSource | null;
}

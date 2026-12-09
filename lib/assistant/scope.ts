/** Same id as VESH_TENANT_ID. Kept local so the server route does not import the browser Supabase client. */
export const ASSISTANT_VESH_WORKSPACE_ID = "00000000-0000-0000-0000-000000000001";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isWorkspaceId(value: string): boolean {
  return UUID_RE.test(value);
}

/**
 * Rows this workspace may read.
 * Another workspace's rows are dropped.
 * Rows with no tenant_id are the pre-column Vesh beta data. Only Vesh sees them.
 */
export function rowsForWorkspace<T extends { tenant_id?: string | null }>(rows: T[], workspaceId: string): T[] {
  const vesh = workspaceId === ASSISTANT_VESH_WORKSPACE_ID;
  return rows.filter(row => {
    if (row.tenant_id == null || row.tenant_id === "") return vesh;
    return row.tenant_id === workspaceId;
  });
}

export interface WorkspaceRead {
  path: string;
  /** When the tenant column is missing, only the Vesh beta may read the table at all. */
  allowUnscopedFallback: boolean;
}

/** PostgREST path. Non-Vesh workspaces never omit the tenant filter. */
export function buildWorkspaceRead(table: string, workspaceId: string, limit = 200): WorkspaceRead | { error: string } {
  if (!/^[a-z_]+$/.test(table)) return { error: "Unknown table." };
  if (workspaceId === ASSISTANT_VESH_WORKSPACE_ID) {
    return {
      path: `${table}?select=*&or=(tenant_id.eq.${ASSISTANT_VESH_WORKSPACE_ID},tenant_id.is.null)&limit=${limit}`,
      allowUnscopedFallback: true,
    };
  }
  if (!isWorkspaceId(workspaceId)) return { error: "Invalid workspace." };
  return {
    path: `${table}?select=*&tenant_id=eq.${workspaceId}&limit=${limit}`,
    allowUnscopedFallback: false,
  };
}

/**
 * Who may approve a measured symbol count.
 * Directors, office admins, and the workspace owner can.
 * Site staff and members can count and reject, and the count stays pending.
 */

import type { StoredDetectedItem } from "./scanRecord";

const DEVICE_ROLE_KEY = "es-count-actor-role";

export type DeviceCountRole = "field" | "office_admin" | "director";

export function canApproveMeasuredCounts(role: string | null | undefined): boolean {
  const key = (role || "").trim().toLowerCase().replace(/[_-]+/g, " ");
  return key === "director" || key === "office admin" || key === "owner";
}

export function loadDeviceCountRole(): DeviceCountRole {
  try {
    const raw = localStorage.getItem(DEVICE_ROLE_KEY);
    if (raw === "director" || raw === "office_admin") return raw;
  } catch {
    /* This browser is keeping the role for the session only. */
  }
  return "field";
}

export function saveDeviceCountRole(role: DeviceCountRole) {
  localStorage.setItem(DEVICE_ROLE_KEY, role);
}

export function deviceRoleLabel(role: string | null | undefined): string {
  if (canApproveMeasuredCounts(role) && (role || "").toLowerCase().includes("office")) return "Office admin";
  if (canApproveMeasuredCounts(role)) return "Director";
  return "On site";
}

export type ConfirmBlock = "missing" | "approval";

function sameLine(id: number, rowId: number): boolean {
  return String(rowId) === String(id);
}

/** Confirm a line. Measured counts stay pending unless this role can approve them. */
export function confirmTakeoffItem(
  items: StoredDetectedItem[],
  id: number,
  role: string | null | undefined,
): { items: StoredDetectedItem[]; allowed: boolean; reason?: ConfirmBlock } {
  const item = items.find(row => sameLine(id, row.id));
  if (!item) return { items, allowed: false, reason: "missing" };
  const needsApproval = Boolean(item.measured) && item.countApproval !== "approved";
  if (needsApproval && !canApproveMeasuredCounts(role)) {
    return { items, allowed: false, reason: "approval" };
  }
  return {
    allowed: true,
    items: items.map(row => {
      if (!sameLine(id, row.id)) return row;
      return {
        ...row,
        status: "confirmed" as const,
        ...(row.measured ? { countApproval: "approved" as const } : {}),
      };
    }),
  };
}

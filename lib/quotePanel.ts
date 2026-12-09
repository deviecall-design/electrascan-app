/**
 * The Price & send panel follows the estimate that was opened,
 * not the next free reference or the workspace default margin.
 */

import { approvalFromRow, type ApprovalStatus } from "./approvalStatus";
import { contractIsFrozen, estimateTotal } from "./estimateTotal";

export interface BoundEstimateRow {
  id?: string | null;
  reference?: string | null;
  ref?: string | null;
  margin_pct?: number | null;
  subtotal?: number | null;
  value?: number | null;
  approval_status?: string | null;
  status?: string | null;
}

export function bindOpenedEstimate(input: {
  openedRef?: string | null;
  scanRef?: string | null;
  estimates: BoundEstimateRow[];
  items: Array<{ qty?: number; unitPrice?: number; status?: string }>;
}): { estimateId: string; marginPct: number; incGst: number; subtotal: number; value: number; locked: boolean; approval: ApprovalStatus | null } | null {
  const wanted = (input.openedRef || "").trim();
  const scanRef = (input.scanRef || "").trim();
  const key = wanted || scanRef;
  if (!key) return null;
  const row = input.estimates.find(item => item.id === key || item.reference === key || item.ref === key);
  if (!row && !wanted) return null;
  const locked = contractIsFrozen(row);
  const total = estimateTotal({
    items: input.items,
    subtotal: row?.subtotal,
    marginPct: row?.margin_pct,
    value: row?.value,
    locked,
  });
  return {
    estimateId: row?.reference || row?.ref || wanted || scanRef,
    marginPct: total.marginPct,
    incGst: total.incGst,
    subtotal: Number(row?.subtotal) || 0,
    value: Number(row?.value) || 0,
    locked,
    approval: row ? approvalFromRow(row) : null,
  };
}

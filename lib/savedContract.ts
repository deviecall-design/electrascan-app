/**
 * The persisted quote `value` is the GST-inclusive contract.
 * Burndown, project reports, milestone claims, and the job header use
 * this figure. Live takeoff lines do not replace a saved contract.
 *
 * That stored value is the same number a frozen quote total uses. When
 * the saved subtotal, margin, and GST recompute to it, both helpers
 * match. When they disagree, this stored value wins.
 *
 * A sent or approved quote with no stored value freezes on the saved
 * subtotal when `locked` is set. A draft with no stored value still
 * follows the live estimate.
 */

import { estimateTotal, storedContractValue, type EstimateTotalInput } from "./estimateTotal";

export interface SavedContract {
  /** GST-inclusive contract. Milestone claims are percentages of this. */
  incGst: number;
  /** Ex-GST contract. The burndown ledger uses this so costs stay ex GST. */
  exGst: number;
  basis: "saved" | "estimated";
}

export function savedContract(input: EstimateTotalInput): SavedContract {
  const stored = storedContractValue(input.value);
  if (stored) {
    return {
      incGst: stored.incGst,
      exGst: stored.exGst,
      basis: "saved",
    };
  }
  const estimated = estimateTotal({
    items: input.items,
    subtotal: input.subtotal,
    marginPct: input.marginPct,
    locked: Boolean(input.locked),
  });
  return {
    incGst: estimated.incGst,
    exGst: estimated.contractExGst,
    basis: "estimated",
  };
}

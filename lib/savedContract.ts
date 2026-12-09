/**
 * The persisted quote `value` is the GST-inclusive contract.
 * Burndown and milestone claims use this figure. Live takeoff lines do not
 * replace a saved contract. Quotes with no saved value still use the
 * live estimate total.
 */

import { estimateTotal, type EstimateTotalInput } from "./estimateTotal";
import { roundCents } from "./quoteTotals";

export interface SavedContract {
  /** GST-inclusive contract. Milestone claims are percentages of this. */
  incGst: number;
  /** Ex-GST contract. The burndown ledger uses this so costs stay ex GST. */
  exGst: number;
  basis: "saved" | "estimated";
}

export function savedContract(input: EstimateTotalInput): SavedContract {
  const value = Number(input.value ?? 0);
  if (Number.isFinite(value) && value > 0) {
    const incGst = roundCents(value);
    return {
      incGst,
      exGst: roundCents(incGst / 1.1),
      basis: "saved",
    };
  }
  const estimated = estimateTotal({
    items: input.items,
    subtotal: input.subtotal,
    marginPct: input.marginPct,
  });
  return {
    incGst: estimated.incGst,
    exGst: estimated.contractExGst,
    basis: "estimated",
  };
}

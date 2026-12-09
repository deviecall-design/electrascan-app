/**
 * One quoted total for an estimate.
 *
 * A draft follows the priced takeoff lines, then the saved subtotal.
 * A quote that has been sent or approved stays on the contract saved
 * with it. Later takeoff edits do not move that contract.
 *
 * The contract dollars are the persisted GST-inclusive `value` when it
 * is present (the same figure `savedContract` uses). When that value
 * was computed from the saved subtotal, margin, and GST, the frozen
 * breakdown stays on the subtotal and the dollars match. When the two
 * disagree, the stored value wins so lists, the job header, burndown,
 * and project reports cannot show different contracts. Margin is the
 * estimate's own margin.
 */

import { approvalFromRow } from "./approvalStatus";
import { quotedSellExGst } from "./jobLink";
import { marginForQuote } from "./margin";
import { AU_GST_RATE, computeQuoteTotals, formatAud, roundCents } from "./quoteTotals";

export interface PricedLine {
  qty?: number;
  unitPrice?: number;
  status?: string;
}

export interface EstimateTotalInput {
  items?: PricedLine[] | null;
  subtotal?: number | null;
  marginPct?: number | null;
  value?: number | null;
  /** Sent, approved, and materials-sent quotes keep the saved contract. */
  locked?: boolean;
}

export interface EstimateTotal {
  /** Line sell, ex GST, before margin. */
  sellExGst: number;
  marginPct: number;
  marginExGst: number;
  /** Sell plus margin, ex GST. This is the contract baseline. */
  contractExGst: number;
  gst: number;
  incGst: number;
  basis: "lines" | "subtotal" | "stored";
}

export function contractIsFrozen(row: {
  approval_status?: string | null;
  status?: string | null;
} | null | undefined): boolean {
  if (!row) return false;
  return approvalFromRow(row) !== "ready_for_approval";
}

export function quoteContract(
  row: {
    subtotal?: number | null;
    margin_pct?: number | null;
    value?: number | null;
    approval_status?: string | null;
    status?: string | null;
  } | null | undefined,
  items?: PricedLine[] | null,
): EstimateTotal {
  return estimateTotal({
    items,
    subtotal: row?.subtotal,
    marginPct: row?.margin_pct,
    value: row?.value,
    locked: contractIsFrozen(row),
  });
}

/** Persisted GST-inclusive contract. Shared with `savedContract`. */
export function storedContractValue(value: number | null | undefined): { incGst: number; exGst: number; gst: number } | null {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const incGst = roundCents(amount);
  const exGst = roundCents(incGst / (1 + AU_GST_RATE));
  return { incGst, exGst, gst: roundCents(incGst - exGst) };
}

function frozenContract(input: EstimateTotalInput): EstimateTotal {
  const marginPct = marginForQuote(input.marginPct);
  const savedSubtotal = Number(input.subtotal ?? 0);
  const hasSubtotal = Number.isFinite(savedSubtotal) && savedSubtotal > 0;
  const stored = storedContractValue(input.value);

  if (hasSubtotal) {
    const totals = computeQuoteTotals(savedSubtotal, marginPct);
    const subtotalEx = roundCents(totals.subtotal + totals.marginAmount);
    if (!stored || (stored.incGst === totals.total && stored.exGst === subtotalEx)) {
      return {
        sellExGst: totals.subtotal,
        marginPct: totals.marginPct,
        marginExGst: totals.marginAmount,
        contractExGst: subtotalEx,
        gst: totals.gst,
        incGst: totals.total,
        basis: "subtotal",
      };
    }
    return {
      sellExGst: totals.subtotal,
      marginPct: totals.marginPct,
      marginExGst: roundCents(stored.exGst - totals.subtotal),
      contractExGst: stored.exGst,
      gst: stored.gst,
      incGst: stored.incGst,
      basis: "stored",
    };
  }

  if (stored) {
    const contractExGst = stored.exGst;
    const divisor = 1 + marginPct / 100;
    const sellExGst = divisor > 0 ? roundCents(contractExGst / divisor) : contractExGst;
    return {
      sellExGst,
      marginPct,
      marginExGst: roundCents(contractExGst - sellExGst),
      contractExGst,
      gst: stored.gst,
      incGst: stored.incGst,
      basis: "stored",
    };
  }

  return {
    sellExGst: 0,
    marginPct,
    marginExGst: 0,
    contractExGst: 0,
    gst: 0,
    incGst: 0,
    basis: "stored",
  };
}

export function estimateTotal(input: EstimateTotalInput): EstimateTotal {
  if (input.locked) return frozenContract(input);
  const lineSell = input.items ? quotedSellExGst(input.items) : 0;
  const savedSubtotal = Number(input.subtotal ?? 0);
  const marginPct = marginForQuote(input.marginPct);
  const sellExGst = lineSell > 0 ? lineSell : (Number.isFinite(savedSubtotal) && savedSubtotal > 0 ? savedSubtotal : 0);
  const basis: EstimateTotal["basis"] = lineSell > 0 ? "lines" : sellExGst > 0 ? "subtotal" : "stored";
  if (sellExGst > 0) {
    const totals = computeQuoteTotals(sellExGst, marginPct);
    return {
      sellExGst: totals.subtotal,
      marginPct: totals.marginPct,
      marginExGst: totals.marginAmount,
      contractExGst: roundCents(totals.subtotal + totals.marginAmount),
      gst: totals.gst,
      incGst: totals.total,
      basis,
    };
  }
  return {
    sellExGst: 0,
    marginPct,
    marginExGst: 0,
    contractExGst: 0,
    gst: 0,
    incGst: roundCents(Number(input.value) || 0),
    basis: "stored",
  };
}

export function formatGstMoney(amount: number, basis: "ex" | "inc"): string {
  return `$${formatAud(amount)} ${basis === "inc" ? "inc GST" : "ex GST"}`;
}

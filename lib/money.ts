/**
 * How ElectraScan shows money.
 *
 * A contract is stored GST-inclusive. Every figure on screen is the ex GST
 * amount, and the text says so. GST is added once, on the estimate's final
 * total: subtotal ex GST, GST (10%), total inc GST. A client tax invoice
 * (the quote PDF and a client invoice) uses that same block.
 *
 * Nothing here writes a stored value.
 */

import { AU_GST_RATE, formatAud, roundCents } from "./quoteTotals";

export type GstBasis = "ex" | "inc";

export interface FormatMoneyOptions {
  /** Defaults to ex GST. Pass "inc" only on the estimate total or a tax invoice. */
  gst?: GstBasis;
  /** Dashboard tiles: $29k ex GST. Exact figures keep cents. */
  compact?: boolean;
}

export function formatMoney(value: number, options: FormatMoneyOptions = {}): string {
  const basis: GstBasis = options.gst ?? "ex";
  const label = basis === "inc" ? "inc GST" : "ex GST";
  const amount = Number.isFinite(value) ? value : 0;
  if (options.compact) {
    const abs = Math.abs(amount);
    const body = abs >= 1000 ? `$${Math.round(abs / 1000)}k` : `$${Math.round(abs)}`;
    return `${amount < 0 ? "−" : ""}${body} ${label}`;
  }
  const sign = amount < 0 ? "−" : "";
  return `${sign}$${formatAud(Math.abs(amount))} ${label}`;
}

/** Ex-GST dollars of a contract stored inclusive of GST. */
export function contractExGst(incGst: number): number {
  const amount = Number(incGst);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return roundCents(roundCents(amount) / (1 + AU_GST_RATE));
}

/** GST on a stored inc-GST contract. Shown only on a final total or tax invoice. */
export function contractGst(incGst: number): number {
  const amount = Number(incGst);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const inclusive = roundCents(amount);
  return roundCents(inclusive - contractExGst(inclusive));
}

export interface ClientInvoiceTotals {
  exGst: number;
  gst: number;
  incGst: number;
}

/** Bottom of a client invoice. The amount passed in is already ex GST. */
export function clientInvoiceTotals(amountExGst: number): ClientInvoiceTotals {
  const exGst = roundCents(Math.max(0, Number(amountExGst) || 0));
  const gst = roundCents(exGst * AU_GST_RATE);
  return { exGst, gst, incGst: roundCents(exGst + gst) };
}

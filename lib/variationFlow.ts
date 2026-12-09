/**
 * Where a variation sits in the same six steps Approvals shows:
 * Draft, Submitted, Builder review, Re-estimate request, New estimate, Final approval.
 *
 * The desktop Variations screen does not have its own status column. These
 * steps are derived from the takeoff chain and the quotes already saved on
 * those scans (estimates.status / estimates.approval_status). variation_reports
 * status is optional and only marks a row superseded — that table's "approved"
 * is an internal note, not builder approval.
 */

import { approvalFromRow, type ApprovalStatus } from "./approvalStatus";
import { cleanDocumentName } from "./documentLabel";
import { quoteStatusFromRecord } from "./quoteStatus";
import { contractIsFrozen } from "./estimateTotal";
import { roundCents } from "./quoteTotals";
import { savedContract } from "./savedContract";
import {
  linesFromDetected,
  variationChain,
  variationProjectKey,
  type TakeoffLine,
  type VariationVersion,
} from "./variationDiff";
import type { RateLike } from "./takeoff";

export const VARIATION_STEPS = [
  "Draft",
  "Submitted",
  "Builder review",
  "Re-estimate request",
  "New estimate",
  "Final approval",
] as const;

export type VariationStepLabel = (typeof VARIATION_STEPS)[number];

export type VariationPhase =
  | "needs_revised_plan"
  | "needs_pricing"
  | "ready_to_submit"
  | "waiting_on_builder"
  | "returned"
  | "new_estimate"
  | "approved"
  | "materials_sent"
  | "superseded";

export type VariationActionId =
  | "upload_revised_plan"
  | "open_takeoff"
  | "submit_for_approval"
  | "open_approvals"
  | "create_new_estimate"
  | "draft_invoice"
  | "export_pdf"
  | "export_csv";

export interface VariationAction {
  id: VariationActionId;
  label: string;
}

export type VariationWait = "you" | "builder" | "nobody";

export interface VariationEstimateSignal {
  id?: string | null;
  reference?: string | null;
  ref?: string | null;
  status?: string | null;
  approval_status?: string | null;
  value?: number | null;
  subtotal?: number | null;
  margin_pct?: number | null;
  client?: string | null;
  project_name?: string | null;
}

export interface VariationFlowInput {
  /** Plans in this job, oldest first. */
  versionCount: number;
  /** The latest plan differs from the one before it. */
  hasLineChanges: boolean;
  /**
   * Distinct quotes linked along the plan chain, oldest first.
   * The first is the original contract when that plan has a quote.
   * An approved original contract is not itself a variation round.
   */
  quotes?: VariationEstimateSignal[];
  /** variation_reports.status, when a row was loaded. Null on the live screen. */
  reportStatus?: "draft" | "approved" | "superseded" | null;
  /** Latest scan id, so "open the takeoff" can be offered. */
  takeoffScanId?: string | null;
}

export interface VariationFlow {
  phase: VariationPhase;
  /** 0–5 while a step is current. 6 means every step is done. */
  currentIndex: number;
  stepLabel: VariationStepLabel;
  chip: string;
  headline: string;
  detail: string;
  waitingOn: VariationWait;
  /** Label Approvals would show for the quote this variation is acting on. */
  approvalsLabel: string | null;
  primary: VariationAction | null;
  secondary: VariationAction[];
  allComplete: boolean;
}

export type VariationStepVisual = "done" | "current" | "upcoming";

const EXPORTS: VariationAction[] = [
  { id: "export_pdf", label: "Export PDF" },
  { id: "export_csv", label: "Export CSV" },
];

const OPEN_TAKEOFF: VariationAction = { id: "open_takeoff", label: "Open takeoff" };
const OPEN_APPROVALS: VariationAction = { id: "open_approvals", label: "Open in Approvals" };
const UPLOAD: VariationAction = { id: "upload_revised_plan", label: "Upload revised plan" };
const SUBMIT: VariationAction = { id: "submit_for_approval", label: "Submit for approval" };
const INVOICE: VariationAction = { id: "draft_invoice", label: "Draft client variation invoice" };
const CREATE_ESTIMATE: VariationAction = { id: "create_new_estimate", label: "Create new estimate" };

function refOf(row: VariationEstimateSignal | null | undefined): string {
  return (row?.reference || row?.ref || "").trim();
}

function sameQuote(a: VariationEstimateSignal | null, b: VariationEstimateSignal | null): boolean {
  const left = refOf(a);
  const right = refOf(b);
  return Boolean(left) && left === right;
}

function approvalOf(row: VariationEstimateSignal | null): ApprovalStatus | null {
  if (!row) return null;
  const approval = (row.approval_status || "").trim();
  const status = (row.status || "").trim().toLowerCase();
  if (!approval && !status) return null;
  return approvalFromRow(row);
}

function dedupedQuotes(quotes: VariationEstimateSignal[] | undefined): VariationEstimateSignal[] {
  const rows: VariationEstimateSignal[] = [];
  for (const quote of quotes ?? []) {
    if (!quote) continue;
    if (rows.some(existing => sameQuote(existing, quote))) continue;
    rows.push(quote);
  }
  return rows;
}

/** A quote Vesh has already sent, or that came back. Not the original approved contract. */
function priorVariationRound(quote: VariationEstimateSignal): boolean {
  const approval = approvalOf(quote);
  return approval === "returned" || approval === "sent_for_signature";
}

function stepOf(currentIndex: number, allComplete: boolean): VariationStepLabel {
  if (allComplete) return "Final approval";
  return VARIATION_STEPS[currentIndex] ?? "Draft";
}

function approvalsLabel(row: VariationEstimateSignal | null): string | null {
  if (!row) return null;
  const approval = (row.approval_status || "").trim();
  const status = (row.status || "").trim();
  if (!approval && !status) return null;
  return quoteStatusFromRecord(row).label;
}

function withoutPrimary(actions: VariationAction[], primary: VariationAction | null): VariationAction[] {
  if (!primary) return actions;
  return actions.filter(action => action.id !== primary.id);
}

export function variationStepStates(flow: Pick<VariationFlow, "currentIndex" | "allComplete">): VariationStepVisual[] {
  return VARIATION_STEPS.map((_, index) => {
    if (flow.allComplete || index < flow.currentIndex) return "done";
    if (index === flow.currentIndex) return "current";
    return "upcoming";
  });
}

export function variationFlow(input: VariationFlowInput): VariationFlow {
  const quotes = dedupedQuotes(input.quotes);
  const revised = quotes.length > 0 && input.versionCount >= 2 ? quotes[quotes.length - 1] : null;
  const revisedApproval = approvalOf(revised);
  const earlierRound = quotes.slice(0, -1).some(priorVariationRound);
  const canOpenTakeoff = Boolean(input.takeoffScanId);

  let phase: VariationPhase;
  let currentIndex: number;
  let allComplete = false;
  let chip: string;
  let headline: string;
  let detail: string;
  let waitingOn: VariationWait;
  let primary: VariationAction | null;
  let secondary: VariationAction[];

  if (revisedApproval === "materials_sent") {
    phase = "materials_sent";
    currentIndex = 6;
    allComplete = true;
    chip = "Materials sent";
    headline = "Nothing is waiting.";
    detail = "Materials have been sent on the approved variation.";
    waitingOn = "nobody";
    primary = OPEN_APPROVALS;
    secondary = [INVOICE, ...EXPORTS];
  } else if (revisedApproval === "approved") {
    phase = "approved";
    currentIndex = 6;
    allComplete = true;
    chip = "Approved";
    headline = "You need to draft the client variation invoice.";
    detail = "Approved inside Vesh. This invoice is the client claim for the variation, not a TLE supplier invoice. The builder does not see this screen.";
    waitingOn = "you";
    primary = INVOICE;
    secondary = [OPEN_APPROVALS, ...EXPORTS];
  } else if (revised && revisedApproval === "returned") {
    phase = "returned";
    currentIndex = 4;
    chip = "Returned";
    headline = `Returned: create a new estimate against ${refOf(revised) || "the original"}.`;
    detail = "A return means Vesh presents a new estimate against the original. This screen is only for Vesh staff.";
    waitingOn = "you";
    primary = CREATE_ESTIMATE;
    secondary = [OPEN_APPROVALS, ...EXPORTS];
  } else if (revised && earlierRound && revisedApproval === "ready_for_approval") {
    phase = "new_estimate";
    currentIndex = 4;
    chip = "New estimate";
    headline = "You need to submit the new estimate.";
    detail = "The new estimate is in. Submit it for internal approval. The builder does not see this screen.";
    waitingOn = "you";
    primary = SUBMIT;
    secondary = [...EXPORTS];
  } else if (revisedApproval === "sent_for_signature") {
    phase = "waiting_on_builder";
    currentIndex = 2;
    chip = "Waiting on builder";
    headline = "Waiting on the builder.";
    detail = "Internal status for Vesh staff. The builder does not see this screen. Approvals calls this “Sent for signature”.";
    waitingOn = "builder";
    primary = OPEN_APPROVALS;
    secondary = [...EXPORTS];
  } else if (revised && (revisedApproval === "ready_for_approval" || revisedApproval === null)) {
    phase = "ready_to_submit";
    currentIndex = 1;
    chip = "Ready to submit";
    headline = "You need to submit this variation.";
    detail = "Approvals calls this “Ready for approval” until you send it.";
    waitingOn = "you";
    primary = SUBMIT;
    secondary = [...EXPORTS];
  } else if (input.versionCount >= 2) {
    phase = "needs_pricing";
    currentIndex = 0;
    chip = "Draft";
    headline = input.hasLineChanges
      ? "You need to create a new estimate for this variation."
      : "You need to upload a drawing that changed.";
    detail = input.hasLineChanges
      ? "Internal only. The new estimate is priced from this takeoff and kept against the original."
      : "This drawing matches the previous takeoff.";
    waitingOn = "you";
    primary = input.hasLineChanges
      ? CREATE_ESTIMATE
      : UPLOAD;
    secondary = input.hasLineChanges ? [UPLOAD, ...EXPORTS] : [];
  } else {
    phase = "needs_revised_plan";
    currentIndex = 0;
    chip = "Draft";
    headline = "You need to upload the revised drawing.";
    detail = "Nothing is with the builder yet.";
    waitingOn = "you";
    primary = UPLOAD;
    secondary = [];
  }

  if (canOpenTakeoff && primary?.id !== "open_takeoff" && !secondary.some(action => action.id === "open_takeoff")) {
    secondary = [...secondary, OPEN_TAKEOFF];
  }
  if (!canOpenTakeoff) {
    if (primary?.id === "open_takeoff") primary = UPLOAD;
    secondary = secondary.filter(action => action.id !== "open_takeoff");
  }

  secondary = withoutPrimary(secondary, primary);

  if (phase !== "approved" && phase !== "materials_sent") {
    secondary = secondary.filter(action => action.id !== "draft_invoice");
    if (primary?.id === "draft_invoice") primary = null;
  }

  if (input.reportStatus === "superseded") {
    phase = "superseded";
    chip = "Superseded";
    headline = "This variation was replaced.";
    detail = "Nothing is waiting on it. Use the latest variation for this job.";
    waitingOn = "nobody";
    primary = null;
    secondary = [...EXPORTS];
  }

  const actingQuote = phase === "needs_revised_plan" || phase === "needs_pricing" ? null : revised;

  return {
    phase,
    currentIndex,
    stepLabel: stepOf(currentIndex, allComplete),
    chip,
    headline,
    detail,
    waitingOn,
    approvalsLabel: approvalsLabel(actingQuote),
    primary,
    secondary,
    allComplete,
  };
}

export interface ContractFigure {
  incGst: number;
  exGst: number;
  basis: "saved" | "estimated";
}

export interface VariationMoney {
  original: ContractFigure | null;
  variationIncGst: number | null;
  variationExGst: number | null;
  next: ContractFigure | null;
  caption: string;
}

export interface VariationContractRow {
  subtotal?: number | null;
  margin_pct?: number | null;
  value?: number | null;
  approval_status?: string | null;
  status?: string | null;
}

/** Sell price for a takeoff line: materials plus labour, ex GST. */
export function contractItemsFromTakeoff(lines: TakeoffLine[]): Array<{ qty: number; unitPrice: number; status: "confirmed" }> {
  return lines.flatMap(line => {
    if (!(line.qty > 0)) return [];
    const unitPrice = roundCents((line.materialUnit ?? line.unitPrice ?? 0) + (line.labourUnit ?? 0));
    if (!(unitPrice > 0)) return [];
    return [{ qty: line.qty, unitPrice, status: "confirmed" as const }];
  });
}

export function variationContract(
  estimate: VariationContractRow | null,
  items: Array<{ qty?: number; unitPrice?: number; status?: string }> | null,
): ContractFigure | null {
  const usable = (items ?? []).some(item => (item.qty ?? 0) > 0 && (item.unitPrice ?? 0) > 0 && item.status !== "rejected");
  const stored = Number(estimate?.value ?? 0) > 0 || Number(estimate?.subtotal ?? 0) > 0;
  if (!estimate && !usable) return null;
  if (estimate && !stored && !usable) return null;
  const contract = savedContract({
    items: items ?? undefined,
    subtotal: estimate?.subtotal,
    marginPct: estimate?.margin_pct,
    value: estimate?.value,
    locked: contractIsFrozen(estimate),
  });
  if (!(contract.incGst > 0)) return null;
  return { incGst: contract.incGst, exGst: contract.exGst, basis: contract.basis };
}

export function variationMoney(input: {
  baseEstimate: VariationContractRow | null;
  baseItems: Array<{ qty?: number; unitPrice?: number; status?: string }> | null;
  revisedEstimate: VariationContractRow | null;
  revisedItems: Array<{ qty?: number; unitPrice?: number; status?: string }> | null;
}): VariationMoney {
  const original = variationContract(input.baseEstimate, input.baseItems);
  const revisedMargin = input.revisedEstimate?.margin_pct ?? input.baseEstimate?.margin_pct;
  const next = input.revisedEstimate
    ? variationContract(input.revisedEstimate, input.revisedItems)
    : variationContract(
      input.revisedItems && revisedMargin != null ? { margin_pct: revisedMargin, status: "draft" } : null,
      input.revisedItems,
    );
  const variationIncGst = original && next ? roundCents(next.incGst - original.incGst) : null;
  const variationExGst = original && next ? roundCents(next.exGst - original.exGst) : null;

  let caption = "No contract figure is available yet.";
  if (original?.basis === "saved" && next?.basis === "saved") {
    caption = "Saved contract, ex GST.";
  } else if (original?.basis === "saved" && next?.basis === "estimated") {
    caption = "The original is the saved contract, ex GST. The new contract is estimated from the revised takeoff until you save the quote.";
  } else if (original && next && (original.basis === "estimated" || next.basis === "estimated")) {
    caption = "Estimated from the takeoff, with margin, ex GST. This is not a saved contract.";
  } else if (original?.basis === "saved") {
    caption = "Saved contract for the original quote. The variation is not priced yet.";
  } else if (original) {
    caption = "Estimated from the original takeoff. The variation is not priced yet.";
  }

  return { original, variationIncGst, variationExGst, next, caption };
}

export interface VariationScanInput {
  id?: string;
  file_name?: string | null;
  client?: string | null;
  estimate_ref?: string | null;
  revision_of?: string | null;
  started_at?: string | null;
  detected_items?: unknown;
}

export interface VariationJob {
  key: string;
  title: string;
  versions: VariationVersion<VariationScanInput>[];
  flow: VariationFlow;
  money: VariationMoney;
  baseEstimate: VariationEstimateSignal | null;
  revisedEstimate: VariationEstimateSignal | null;
  takeoffScanId: string | null;
  quoteReference: string | null;
}

function placeholderClient(value: string | null | undefined): boolean {
  const text = (value || "").trim();
  return !text || /^client not set$/i.test(text);
}

export function variationJobTitle(scan: { client?: string | null; file_name?: string | null } | null | undefined): string {
  if (!scan) return "Unassigned takeoff";
  if (!placeholderClient(scan.client)) return String(scan.client).trim();
  return cleanDocumentName(scan.file_name) || "Unassigned takeoff";
}

function estimateForScan(
  scan: VariationScanInput,
  estimates: VariationEstimateSignal[],
): VariationEstimateSignal | null {
  const ref = (scan.estimate_ref || "").trim();
  if (!ref) return null;
  return estimates.find(row => refOf(row) === ref) ?? null;
}

export function buildVariationJobs(
  scans: VariationScanInput[],
  estimates: VariationEstimateSignal[],
  rates: RateLike[] = [],
  reportStatusByKey: Record<string, "draft" | "approved" | "superseded" | null | undefined> = {},
): VariationJob[] {
  const withLines = scans.filter(scan => linesFromDetected(scan.detected_items, rates).length > 0);
  const keys = [...new Set(withLines.map(scan => variationProjectKey(scan)))];
  const jobs = keys.map(key => {
    const versions = variationChain(withLines, key, rates);
    const first = versions[0];
    const last = versions[versions.length - 1];
    const quotes: VariationEstimateSignal[] = [];
    for (const version of versions) {
      const estimate = estimateForScan(version.scan, estimates);
      if (estimate && !quotes.some(existing => sameQuote(existing, estimate))) quotes.push(estimate);
    }
    const baseEstimate = first ? estimateForScan(first.scan, estimates) : null;
    const latestEstimate = last ? estimateForScan(last.scan, estimates) : null;
    const revisedEstimate = latestEstimate && !sameQuote(baseEstimate, latestEstimate) ? latestEstimate : null;
    const latestChanges = last && versions.length > 1 ? last.changes.length > 0 : false;
    const takeoffScanId = last?.scan.id || first?.scan.id || null;
    const flow = variationFlow({
      versionCount: versions.length,
      hasLineChanges: latestChanges,
      quotes: revisedEstimate ? quotes : [],
      reportStatus: reportStatusByKey[key] ?? null,
      takeoffScanId,
    });
    const money = variationMoney({
      baseEstimate,
      baseItems: contractItemsFromTakeoff(first?.lines ?? []),
      revisedEstimate,
      revisedItems: versions.length > 1 ? contractItemsFromTakeoff(last?.lines ?? []) : null,
    });
    return {
      key,
      title: variationJobTitle(first?.scan),
      versions,
      flow,
      money,
      baseEstimate,
      revisedEstimate,
      takeoffScanId,
      quoteReference: refOf(revisedEstimate) || refOf(baseEstimate) || null,
      latestMs: Date.parse(last?.scan.started_at || "") || 0,
    };
  });

  return jobs
    .sort((a, b) => b.latestMs - a.latestMs)
    .map(({ latestMs: _latest, ...job }) => job);
}

/**
 * Variance of a new estimate against the original quote on the same job.
 * Line diffs reuse the takeoff comparison. Contract dollars reuse savedContract.
 */

import { linesOf, diffTakeoffLines, type TakeoffLine, type VariationLine } from "./variationDiff";
import {
  contractItemsFromTakeoff,
  variationMoney,
  type VariationContractRow,
} from "./variationFlow";

export const REVISION_META = "revision_of";

export function revisionLine(reference: string) {
  return {
    meta: REVISION_META,
    description: "Revision of",
    qty: 0,
    unitPrice: 0,
    reference,
  };
}

export function revisionReference(lineItems: unknown): string | null {
  if (!Array.isArray(lineItems)) return null;
  for (const row of lineItems) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (record.meta === REVISION_META && typeof record.reference === "string" && record.reference.trim()) {
      return record.reference.trim();
    }
  }
  return null;
}

export interface EstimateVariance {
  originalRef: string | null;
  changes: VariationLine[];
  added: number;
  removed: number;
  changed: number;
  originalIncGst: number | null;
  nextIncGst: number | null;
  differenceIncGst: number | null;
  caption: string;
}

export function estimateVariance(input: {
  originalRef?: string | null;
  originalLines: TakeoffLine[];
  nextLines: TakeoffLine[];
  originalEstimate: VariationContractRow | null;
  nextEstimate: VariationContractRow | null;
}): EstimateVariance {
  const changes = diffTakeoffLines(input.originalLines, input.nextLines);
  const money = variationMoney({
    baseEstimate: input.originalEstimate,
    baseItems: contractItemsFromTakeoff(input.originalLines),
    revisedEstimate: input.nextEstimate,
    revisedItems: contractItemsFromTakeoff(input.nextLines),
  });
  return {
    originalRef: input.originalRef ?? null,
    changes,
    added: changes.filter(line => line.change === "added").length,
    removed: changes.filter(line => line.change === "removed").length,
    changed: changes.filter(line => line.change === "increased" || line.change === "decreased").length,
    originalIncGst: money.original?.incGst ?? null,
    nextIncGst: money.next?.incGst ?? null,
    differenceIncGst: money.variationIncGst,
    caption: money.caption,
  };
}

export function varianceFromEstimates(
  original: { reference?: string | null; ref?: string | null; line_items?: unknown } & VariationContractRow | null,
  next: { reference?: string | null; ref?: string | null; line_items?: unknown } & VariationContractRow | null,
): EstimateVariance | null {
  if (!original || !next) return null;
  const originalRef = original.reference || original.ref || null;
  if (!originalRef) return null;
  return estimateVariance({
    originalRef,
    originalLines: linesOf(original),
    nextLines: linesOf(next),
    originalEstimate: original,
    nextEstimate: next,
  });
}

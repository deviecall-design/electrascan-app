/**
 * Turn kept matches into takeoff marks. Quantity is the kept count.
 * A new line stays pending until a director or office admin approves it.
 * Keeping more hits on a line that already exists adds to its marks.
 * An approved count stays approved when that quantity does not change.
 * Price is applied by the workspace from the labour card and the TLE list.
 */

import {
  isMeasuredItem,
  type DetectionStatus,
  type PlanMark,
  type StoredDetectedItem,
} from "../scanRecord";
import {
  GROUP_LABEL,
  rateForItem,
  type RateLike,
  type TakeoffGroupId,
} from "../takeoff";
import { boxesCrowd } from "./geometry";
import type { SymbolHit } from "./types";

export interface ApplyMatchInput {
  target: { kind: "existing"; id: number } | { kind: "new"; group: TakeoffGroupId };
  hits: SymbolHit[];
  pageIndex: number;
  rates?: RateLike[];
}

const SYMBOL: Record<TakeoffGroupId, string> = {
  gpo: "GPO",
  downlight: "LT",
  data: "DC",
  smoke: "SA",
  switchboard: "DB",
  other: "EL",
};

function nextId(items: StoredDetectedItem[]): number {
  return items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
}

export function marksFromHits(hits: SymbolHit[], pageIndex: number): PlanMark[] {
  return hits.map(hit => ({
    x: hit.box.x + hit.box.w / 2,
    y: hit.box.y + hit.box.h / 2,
    page: pageIndex,
    box: { ...hit.box },
    source: "match" as const,
    confidence: hit.confidence,
    rejected: false,
  }));
}

export function keptMatchCount(marks: PlanMark[] | undefined): number {
  return (marks ?? []).filter(mark => mark.source === "match" && !mark.rejected).length;
}

export { isMeasuredItem };

function markPage(mark: PlanMark): number {
  return typeof mark.page === "number" ? mark.page : 0;
}

function copyMark(mark: PlanMark): PlanMark {
  return { ...mark, ...(mark.box ? { box: { ...mark.box } } : {}) };
}

/**
 * Keep marks from other pages. On this page, drop a new box that sits on
 * one already kept (same test as symbol-match non-maximum suppression).
 */
export function mergeMatchMarks(existing: PlanMark[], incoming: PlanMark[], pageIndex: number): PlanMark[] {
  const merged = existing.map(copyMark);
  for (const mark of incoming) {
    const duplicate = merged.some(other => (
      markPage(other) === pageIndex
      && other.box
      && mark.box
      && boxesCrowd(other.box, mark.box)
    ));
    if (!duplicate) merged.push(mark);
  }
  return merged;
}

function countedMarks(marks: PlanMark[]): PlanMark[] {
  return marks.filter(mark => !mark.rejected);
}

/**
 * A changed count is no longer the count a director approved, so it goes
 * back to pending. Confirmed meant that approval, so it returns to ai.
 * A line the user added or rejected keeps that status.
 * An unchanged count keeps its approval and its status.
 */
function approvalAfterMerge(
  item: StoredDetectedItem,
  nextQty: number,
): { countApproval: "pending" | "approved"; status?: DetectionStatus } {
  if (nextQty === item.qty) {
    return {
      countApproval: item.countApproval ?? "pending",
      ...(item.status ? { status: item.status } : {}),
    };
  }
  const status: DetectionStatus = item.status === "added" || item.status === "rejected" ? item.status : "ai";
  return { countApproval: "pending", status };
}

export function applyMeasuredMatches(items: StoredDetectedItem[], input: ApplyMatchInput): StoredDetectedItem[] {
  const kept = input.hits.filter(hit => hit.confidence > 0);
  const marks = marksFromHits(kept, input.pageIndex);
  const qty = marks.length;
  const average = qty === 0 ? 0 : marks.reduce((sum, mark) => sum + (mark.confidence || 0), 0) / qty;
  if (input.target.kind === "existing") {
    const targetId = input.target.id;
    return items.map(item => {
      if (item.id !== targetId) return item;
      const merged = mergeMatchMarks(item.marks ?? [], marks, input.pageIndex);
      const counted = countedMarks(merged);
      const nextQty = counted.length;
      const nextAverage = nextQty === 0
        ? item.conf
        : counted.reduce((sum, mark) => sum + (mark.confidence || 0), 0) / nextQty;
      return {
        ...item,
        qty: nextQty,
        marks: merged,
        conf: nextAverage,
        x: counted[0]?.x ?? item.x,
        y: counted[0]?.y ?? item.y,
        measured: true,
        ...approvalAfterMerge(item, nextQty),
      };
    });
  }
  const group = input.target.group;
  const draft: StoredDetectedItem = {
    id: nextId(items),
    symbol: SYMBOL[group],
    qty,
    desc: GROUP_LABEL[group].replace(/s$/, ""),
    rateCode: "",
    conf: average,
    x: marks[0]?.x ?? 0,
    y: marks[0]?.y ?? 0,
    group,
    status: "ai",
    marks,
    measured: true,
    countApproval: "pending",
    category: GROUP_LABEL[group],
    unit: "ea",
  };
  const priced = rateForItem(draft, input.rates ?? []);
  return [...items, { ...draft, rateCode: priced.code }];
}

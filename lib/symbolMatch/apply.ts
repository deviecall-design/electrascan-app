/**
 * Turn kept matches into takeoff marks. Quantity is the kept count.
 * The line stays pending until a director or office admin approves it.
 * Price is applied by the workspace from the labour card and the TLE list.
 */

import { isMeasuredItem, type PlanMark, type StoredDetectedItem } from "../scanRecord";
import {
  GROUP_LABEL,
  rateForItem,
  type RateLike,
  type TakeoffGroupId,
} from "../takeoff";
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

export function applyMeasuredMatches(items: StoredDetectedItem[], input: ApplyMatchInput): StoredDetectedItem[] {
  const kept = input.hits.filter(hit => hit.confidence > 0);
  const marks = marksFromHits(kept, input.pageIndex);
  const qty = marks.length;
  const average = qty === 0 ? 0 : marks.reduce((sum, mark) => sum + (mark.confidence || 0), 0) / qty;
  if (input.target.kind === "existing") {
    const targetId = input.target.id;
    return items.map(item => {
      if (item.id !== targetId) return item;
      return {
        ...item,
        qty,
        marks,
        conf: average,
        x: marks[0]?.x ?? item.x,
        y: marks[0]?.y ?? item.y,
        measured: true,
        countApproval: "pending" as const,
        status: "ai" as const,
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

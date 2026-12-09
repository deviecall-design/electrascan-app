import type { DrawnPath, PagePoint, SampleBox, SymbolHit, SymbolRotation } from "./types";

export interface PageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function dist(a: PagePoint, b: PagePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function rotatePoint(x: number, y: number, degrees: number): PagePoint {
  const r = (degrees * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: x * c - y * s, y: x * s + y * c };
}

/** Rigid map: mirror, rotate about origin, then translate origin onto dest. */
export function mapPoint(p: PagePoint, origin: PagePoint, rotation: number, mirror: boolean, dest: PagePoint): PagePoint {
  let x = p.x - origin.x;
  let y = p.y - origin.y;
  if (mirror) x = -x;
  const q = rotatePoint(x, y, rotation);
  return { x: q.x + dest.x, y: q.y + dest.y };
}

export function mapPath(path: DrawnPath, origin: PagePoint, rotation: number, mirror: boolean, dest: PagePoint): DrawnPath {
  return {
    kind: path.kind,
    points: path.points.map(point => mapPoint(point, origin, rotation, mirror, dest)),
  };
}

export function centroid(points: PagePoint[]): PagePoint {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

export function pathLength(path: DrawnPath): number {
  let length = 0;
  for (let i = 1; i < path.points.length; i += 1) {
    length += dist(path.points[i - 1], path.points[i]);
  }
  return length;
}

export function boundsOfPoints(points: PagePoint[]): PageRect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
}

export function boundsOfPaths(paths: DrawnPath[]): PageRect {
  return boundsOfPoints(paths.flatMap(path => path.points));
}

export function percentToPage(box: SampleBox, width: number, height: number): PageRect {
  return {
    x: (box.x / 100) * width,
    y: (box.y / 100) * height,
    w: (box.w / 100) * width,
    h: (box.h / 100) * height,
  };
}

export function pageToPercent(rect: PageRect, width: number, height: number): SampleBox {
  const safeW = width || 1;
  const safeH = height || 1;
  return {
    x: (rect.x / safeW) * 100,
    y: (rect.y / safeH) * 100,
    w: (rect.w / safeW) * 100,
    h: (rect.h / safeH) * 100,
  };
}

export function boxCenter(box: SampleBox): PagePoint {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

export function iou(a: SampleBox, b: SampleBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const w = x2 - x1;
  const h = y2 - y1;
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  const union = a.w * a.h + b.w * b.h - inter;
  return union <= 0 ? 0 : inter / union;
}

/** True when two boxes are the same symbol: IoU, or centres closer than 0.45 of the larger side. */
export function boxesCrowd(a: SampleBox, b: SampleBox, overlap = 0.35): boolean {
  if (iou(a, b) >= overlap) return true;
  const left = boxCenter(a);
  const right = boxCenter(b);
  const limit = 0.45 * Math.max(a.w, a.h, b.w, b.h);
  return Math.hypot(left.x - right.x, left.y - right.y) < limit;
}

export function nms(hits: SymbolHit[], overlap = 0.35): SymbolHit[] {
  const ordered = hits.slice().sort((a, b) => b.confidence - a.confidence);
  const kept: SymbolHit[] = [];
  for (const hit of ordered) {
    const crowded = kept.some(other => boxesCrowd(hit.box, other.box, overlap));
    if (!crowded) kept.push(hit);
  }
  return kept;
}

export function pointInRect(point: PagePoint, rect: PageRect, pad = 0): boolean {
  return point.x >= rect.x - pad
    && point.y >= rect.y - pad
    && point.x <= rect.x + rect.w + pad
    && point.y <= rect.y + rect.h + pad;
}

/** Bottom-right title block, unless the sample itself sits in that corner. */
export function inTitleBlock(rect: PageRect, page: { width: number; height: number }, sample: PageRect): boolean {
  const sampleCenter = { x: sample.x + sample.w / 2, y: sample.y + sample.h / 2 };
  const blocked = (point: PagePoint) => point.x > page.width * 0.75 && point.y > page.height * 0.78;
  if (blocked(sampleCenter)) return false;
  return blocked({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
}

export function resample(points: PagePoint[], count: number): PagePoint[] {
  if (points.length === 0) return [];
  if (points.length === 1 || count <= 1) return [points[0]];
  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) lengths.push(lengths[i - 1] + dist(points[i - 1], points[i]));
  const total = lengths[lengths.length - 1];
  if (total <= 0) return Array.from({ length: count }, () => ({ ...points[0] }));
  const out: PagePoint[] = [];
  for (let i = 0; i < count; i += 1) {
    const target = (total * i) / (count - 1);
    let index = 1;
    while (index < lengths.length - 1 && lengths[index] < target) index += 1;
    const span = lengths[index] - lengths[index - 1] || 1;
    const t = (target - lengths[index - 1]) / span;
    const a = points[index - 1];
    const b = points[index];
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/** Best alignment of two polylines that already share a coordinate space. */
export function chainDistance(a: PagePoint[], b: PagePoint[]): number {
  if (a.length === 0 || b.length === 0) return Infinity;
  const left = resample(a, 8);
  const right = resample(b, 8);
  let best = Infinity;
  const sequences = [right, right.slice().reverse()];
  for (const seq of sequences) {
    for (let shift = 0; shift < seq.length; shift += 1) {
      let sum = 0;
      for (let i = 0; i < left.length; i += 1) {
        sum += dist(left[i], seq[(i + shift) % seq.length]);
      }
      best = Math.min(best, sum / left.length);
    }
  }
  return best;
}

export const ROTATIONS: SymbolRotation[] = [0, 90, 180, 270];

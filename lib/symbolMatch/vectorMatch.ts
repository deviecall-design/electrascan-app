import {
  boundsOfPaths,
  centroid,
  chainDistance,
  inTitleBlock,
  mapPath,
  nms,
  pageToPercent,
  pathLength,
  percentToPage,
  pointInRect,
  ROTATIONS,
} from "./geometry";
import type { DrawnPath, PageDrawing, SampleBox, SymbolHit } from "./types";

export interface VectorMatchOptions {
  /** Hits below this are dropped. The slider filters again without searching. */
  minConfidence?: number;
  excludeTitleBlock?: boolean;
}

function lengthClose(a: number, b: number, ratio: number): boolean {
  const scale = Math.max(a, b, 0.5);
  return Math.abs(a - b) <= Math.max(1.25, scale * ratio);
}

function mostlyInside(path: DrawnPath, rect: ReturnType<typeof percentToPage>): boolean {
  if (path.points.length < 2) return false;
  const inside = path.points.filter(point => pointInRect(point, rect, 0.6)).length;
  const length = pathLength(path);
  const limit = Math.max(rect.w, rect.h, 4) * 2.6;
  return inside / path.points.length >= 0.72 && length <= limit && length > 0.4;
}

function usablePaths(paths: DrawnPath[], page: { width: number; height: number }): DrawnPath[] {
  const pageArea = Math.max(page.width * page.height, 1);
  return paths.filter(path => {
    if (path.points.length < 2) return false;
    const box = boundsOfPaths([path]);
    if (box.w * box.h > pageArea * 0.45) return false;
    return pathLength(path) > 0.4;
  });
}

/**
 * Find repeated path groups on one sheet.
 * Scale is fixed. Rotation is 90-degree steps, with an optional mirror.
 */
export function vectorMatch(
  drawing: Pick<PageDrawing, "width" | "height" | "paths">,
  sample: SampleBox,
  options: VectorMatchOptions = {},
): SymbolHit[] {
  const minConfidence = options.minConfidence ?? 0.5;
  const page = { width: drawing.width, height: drawing.height };
  if (page.width <= 0 || page.height <= 0) return [];
  const sampleRect = percentToPage(sample, page.width, page.height);
  const paths = usablePaths(drawing.paths, page);
  const samplePaths = paths.filter(path => mostlyInside(path, sampleRect));
  if (samplePaths.length === 0) return [];

  const anchor = samplePaths.reduce((best, path) => (pathLength(path) > pathLength(best) ? path : best));
  const anchorLength = pathLength(anchor);
  const anchorCenter = centroid(anchor.points);
  const symbolSize = Math.max(sampleRect.w, sampleRect.h, 4);
  const tolerance = Math.max(1.35, symbolSize * 0.14);
  const candidates = paths.filter(path => lengthClose(pathLength(path), anchorLength, 0.2));
  const hits: SymbolHit[] = [];

  for (const candidate of candidates) {
    const dest = centroid(candidate.points);
    for (const mirrored of [false, true]) {
      for (const rotation of ROTATIONS) {
        let matched = 0;
        let quality = 0;
        for (const samplePath of samplePaths) {
          const expected = mapPath(samplePath, anchorCenter, rotation, mirrored, dest);
          const expectedCenter = centroid(expected.points);
          const expectedLength = pathLength(samplePath);
          let best = Infinity;
          for (const path of paths) {
            if (!lengthClose(pathLength(path), expectedLength, 0.22)) continue;
            if (Math.hypot(centroid(path.points).x - expectedCenter.x, centroid(path.points).y - expectedCenter.y) > tolerance) {
              continue;
            }
            best = Math.min(best, chainDistance(path.points, expected.points));
          }
          if (best <= tolerance) {
            matched += 1;
            quality += 1 - best / tolerance;
          }
        }
        const coverage = matched / samplePaths.length;
        if (coverage < 0.67) continue;
        const confidence = Math.max(0, Math.min(1, coverage * 0.75 + (quality / samplePaths.length) * 0.25));
        if (confidence < minConfidence) continue;
        const placed = samplePaths.map(path => mapPath(path, anchorCenter, rotation, mirrored, dest));
        const rect = boundsOfPaths(placed);
        const padded = {
          x: rect.x - symbolSize * 0.08,
          y: rect.y - symbolSize * 0.08,
          w: rect.w + symbolSize * 0.16,
          h: rect.h + symbolSize * 0.16,
        };
        if (options.excludeTitleBlock !== false && inTitleBlock(padded, page, sampleRect)) continue;
        hits.push({
          box: pageToPercent(padded, page.width, page.height),
          confidence,
          rotation,
          mirrored,
        });
      }
    }
  }

  return nms(hits, 0.4);
}

import { rasterMatch } from "./rasterMatch";
import type { MatchResult, PageDrawing, SampleBox } from "./types";
import { vectorMatch } from "./vectorMatch";

export interface PagePixels {
  gray: Uint8Array;
  width: number;
  height: number;
}

/** A page with real path geometry is searched as vectors. Scans fall through. */
export function pageIsVector(drawing: Pick<PageDrawing, "width" | "height" | "paths" | "imageArea">): boolean {
  const short = drawing.paths.filter(path => {
    const first = path.points[0];
    const last = path.points[path.points.length - 1];
    if (!first || !last) return false;
    return Math.hypot(last.x - first.x, last.y - first.y) < drawing.width * 0.25 || path.points.length > 2;
  });
  if (short.length >= 6 && drawing.imageArea < drawing.width * drawing.height * 0.45) return true;
  return short.length >= 12;
}

/**
 * Vector paths first. Raster template matching only when the sample
 * has no usable paths, or the page is a scan.
 */
export function matchOnPage(drawing: PageDrawing, sample: SampleBox, pixels?: PagePixels | null): MatchResult {
  const vectorHits = pageIsVector(drawing) ? vectorMatch(drawing, sample) : [];
  if (vectorHits.length > 0) {
    return { engine: "vector", hits: vectorHits, pageWidth: drawing.width, pageHeight: drawing.height };
  }
  if (pixels && pixels.gray.length >= pixels.width * pixels.height) {
    return {
      engine: "raster",
      hits: rasterMatch(pixels.gray, pixels.width, pixels.height, sample),
      pageWidth: drawing.width,
      pageHeight: drawing.height,
    };
  }
  return { engine: "vector", hits: vectorHits, pageWidth: drawing.width, pageHeight: drawing.height };
}

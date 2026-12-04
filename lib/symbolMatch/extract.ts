/**
 * Read one PDF page into page-point paths (y down) and a grayscale render.
 * The render uses the same top-left orientation as the plan preview.
 */

import * as mupdf from "mupdf";
import type { DrawnPath, PageDrawing, PagePoint } from "./types";

function applyMatrix(matrix: number[], x: number, y: number): PagePoint {
  return {
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5],
  };
}

function flatten(p0: PagePoint, p1: PagePoint, p2: PagePoint, p3: PagePoint): PagePoint[] {
  const points: PagePoint[] = [];
  for (let step = 1; step <= 4; step += 1) {
    const t = step / 4;
    const mt = 1 - t;
    points.push({
      x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
      y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return points;
}

function endpointKey(point: PagePoint): string {
  return `${Math.round(point.x)}:${Math.round(point.y)}`;
}

/** Stitch line segments that share an endpoint back into symbol outlines. */
export function joinPaths(paths: DrawnPath[], tolerance = 1.6): DrawnPath[] {
  const open = paths
    .filter(path => path.points.length >= 2)
    .map(path => ({ kind: path.kind, points: path.points.slice() }));
  const dist = (a: PagePoint, b: PagePoint) => Math.hypot(a.x - b.x, a.y - b.y);
  let moved = true;
  while (moved) {
    moved = false;
    const index = new Map<string, number>();
    open.forEach((path, i) => {
      index.set(endpointKey(path.points[0]), i);
      index.set(endpointKey(path.points[path.points.length - 1]), i);
    });
    for (let i = 0; i < open.length; i += 1) {
      const path = open[i];
      const ends: Array<{ point: PagePoint; atStart: boolean }> = [
        { point: path.points[path.points.length - 1], atStart: false },
        { point: path.points[0], atStart: true },
      ];
      for (const end of ends) {
        const hit = index.get(endpointKey(end.point));
        if (hit == null || hit === i) continue;
        const other = open[hit];
        const otherStart = dist(end.point, other.points[0]) <= tolerance;
        const otherEnd = dist(end.point, other.points[other.points.length - 1]) <= tolerance;
        if (!otherStart && !otherEnd) continue;
        const incoming = otherStart ? other.points : other.points.slice().reverse();
        open[i] = {
          kind: path.kind,
          points: end.atStart ? incoming.slice(0, -1).concat(path.points) : path.points.concat(incoming.slice(1)),
        };
        open.splice(hit, 1);
        moved = true;
        break;
      }
      if (moved) break;
    }
  }
  return open;
}

export interface ExtractedPage {
  drawing: PageDrawing;
  gray: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
}

export function extractPage(data: Uint8Array, pageIndex: number): ExtractedPage {
  const doc = mupdf.Document.openDocument(data, "application/pdf");
  try {
    const page = doc.loadPage(pageIndex);
    try {
      const bounds = page.getBounds();
      const x0 = bounds[0];
      const y0 = bounds[1];
      const width = bounds[2] - bounds[0];
      const height = bounds[3] - bounds[1];
      // MuPDF's device space for this render is already top-left, y down,
      // matching the plan preview. Do not flip it again.
      const toDown = (point: PagePoint): PagePoint => ({
        x: point.x - x0,
        y: point.y - y0,
      });
      const collected: DrawnPath[] = [];
      let imageArea = 0;
      const device = new mupdf.Device({
        fillPath(path, _evenOdd, ctm) {
          collected.push(...walkPath(path, ctm, "fill", toDown));
        },
        strokePath(path, _stroke, ctm) {
          collected.push(...walkPath(path, ctm, "stroke", toDown));
        },
        fillImage(_image, ctm) {
          imageArea += Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]);
        },
      });
      page.run(device, mupdf.Matrix.identity);
      device.close();

      const scale = Math.min(1.5, 900 / Math.max(width, height, 1));
      const pixmap = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false);
      const pixelWidth = pixmap.getWidth();
      const pixelHeight = pixmap.getHeight();
      const pixels = pixmap.getPixels();
      const components = pixmap.getNumberOfComponents();
      const gray = new Uint8Array(pixelWidth * pixelHeight);
      for (let i = 0; i < gray.length; i += 1) {
        const offset = i * components;
        gray[i] = Math.round(pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114);
      }
      pixmap.destroy();

      return {
        drawing: {
          width,
          height,
          paths: joinPaths(collected),
          imageArea,
        },
        gray,
        pixelWidth,
        pixelHeight,
      };
    } finally {
      page.destroy();
    }
  } finally {
    doc.destroy();
  }
}

function walkPath(
  path: mupdf.Path,
  ctm: number[],
  kind: DrawnPath["kind"],
  toDown: (point: PagePoint) => PagePoint,
): DrawnPath[] {
  const paths: DrawnPath[] = [];
  let current: PagePoint[] = [];
  const push = (x: number, y: number) => {
    current.push(toDown(applyMatrix(ctm, x, y)));
  };
  const flush = () => {
    if (current.length >= 2) paths.push({ kind, points: current });
    current = [];
  };
  path.walk({
    moveTo(x, y) {
      flush();
      push(x, y);
    },
    lineTo(x, y) {
      push(x, y);
    },
    curveTo(x1, y1, x2, y2, x3, y3) {
      const p0 = current[current.length - 1] ?? toDown(applyMatrix(ctm, x1, y1));
      const p1 = toDown(applyMatrix(ctm, x1, y1));
      const p2 = toDown(applyMatrix(ctm, x2, y2));
      const p3 = toDown(applyMatrix(ctm, x3, y3));
      current.push(...flatten(p0, p1, p2, p3));
    },
    closePath() {
      if (current.length > 1) current.push({ ...current[0] });
      flush();
    },
  });
  flush();
  return paths;
}

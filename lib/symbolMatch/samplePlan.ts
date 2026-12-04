/**
 * A small electrical sheet used to measure precision and recall.
 * Coordinates are page points, y down. The same geometry is drawn into
 * a PDF and into a raster so both engines can be scored.
 */

import { PDFDocument, rgb } from "pdf-lib";
import { boundsOfPaths, mapPoint, pageToPercent } from "./geometry";
import type { DrawnPath, PageDrawing, PagePoint, SampleBox } from "./types";

export const SAMPLE_PAGE = { width: 841, height: 595 };

export interface PlacedSymbol {
  id: string;
  kind: "gpo" | "downlight" | "smoke";
  center: PagePoint;
  rotation: 0 | 90 | 180 | 270;
  mirrored: boolean;
  /** Sitting in the title block. A search elsewhere must not count it. */
  titleBlock: boolean;
}

function circle(cx: number, cy: number, radius: number, steps = 16): PagePoint[] {
  const points: PagePoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    points.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
  }
  return points;
}

function place(points: PagePoint[], at: PlacedSymbol): PagePoint[] {
  return points.map(point => mapPoint(point, { x: 0, y: 0 }, at.rotation, at.mirrored, at.center));
}

function symbolPaths(at: PlacedSymbol): DrawnPath[] {
  if (at.kind === "gpo") {
    return [
      { kind: "stroke", points: place(circle(0, 0, 12), at) },
      { kind: "stroke", points: place([{ x: -16, y: 0 }, { x: 16, y: 0 }], at) },
      { kind: "stroke", points: place([{ x: 8, y: -6 }, { x: 8, y: 6 }], at) },
    ];
  }
  if (at.kind === "downlight") {
    return [
      { kind: "stroke", points: place(circle(0, 0, 9), at) },
      { kind: "stroke", points: place([{ x: -8, y: 0 }, { x: 8, y: 0 }], at) },
      { kind: "stroke", points: place([{ x: 0, y: -8 }, { x: 0, y: 8 }], at) },
    ];
  }
  return [
    { kind: "stroke", points: place(circle(0, 0, 12), at) },
    { kind: "stroke", points: place(circle(0, 0, 5), at) },
  ];
}

export function sampleSymbols(): PlacedSymbol[] {
  const gpos: PlacedSymbol[] = [
    ["g1", 90, 80, 0, false],
    ["g2", 180, 80, 0, false],
    ["g3", 270, 80, 0, false],
    ["g4", 90, 170, 0, false],
    ["g5", 180, 170, 0, false],
    ["g6", 360, 170, 0, false],
    ["g7", 90, 270, 0, false],
    ["g8", 250, 270, 0, false],
    ["g9", 430, 120, 90, false],
    ["g10", 520, 210, 180, false],
    ["g11", 610, 150, 270, false],
    ["g12", 150, 380, 0, true],
  ].map(([id, x, y, rotation, mirrored]) => ({
    id: String(id),
    kind: "gpo" as const,
    center: { x: Number(x), y: Number(y) },
    rotation: rotation as 0 | 90 | 180 | 270,
    mirrored: Boolean(mirrored),
    titleBlock: false,
  }));
  const lights: PlacedSymbol[] = [
    [140, 460],
    [240, 460],
    [340, 460],
    [440, 390],
    [540, 390],
  ].map(([x, y], index) => ({
    id: `l${index}`,
    kind: "downlight" as const,
    center: { x, y },
    rotation: 0 as const,
    mirrored: false,
    titleBlock: false,
  }));
  const smokes: PlacedSymbol[] = [
    [700, 90],
    [700, 180],
    [700, 270],
  ].map(([x, y], index) => ({
    id: `s${index}`,
    kind: "smoke" as const,
    center: { x, y },
    rotation: 0 as const,
    mirrored: false,
    titleBlock: false,
  }));
  const legend: PlacedSymbol = {
    id: "legend-gpo",
    kind: "gpo",
    center: { x: 760, y: 540 },
    rotation: 0,
    mirrored: false,
    titleBlock: true,
  };
  return [...gpos, ...lights, ...smokes, legend];
}

function wallPaths(): DrawnPath[] {
  const lines: PagePoint[][] = [
    [{ x: 30, y: 40 }, { x: 680, y: 40 }],
    [{ x: 30, y: 40 }, { x: 30, y: 500 }],
    [{ x: 30, y: 500 }, { x: 680, y: 500 }],
    [{ x: 680, y: 40 }, { x: 680, y: 500 }],
    [{ x: 30, y: 230 }, { x: 680, y: 230 }],
    [{ x: 400, y: 40 }, { x: 400, y: 500 }],
  ];
  return lines.map(points => ({ kind: "stroke" as const, points }));
}

function titleBlockPaths(): DrawnPath[] {
  return [{
    kind: "stroke",
    points: [
      { x: 690, y: 470 },
      { x: 820, y: 470 },
      { x: 820, y: 575 },
      { x: 690, y: 575 },
      { x: 690, y: 470 },
    ],
  }];
}

export function sampleDrawing(): PageDrawing {
  const paths = [
    ...wallPaths(),
    ...titleBlockPaths(),
    ...sampleSymbols().flatMap(symbolPaths),
  ];
  return { ...SAMPLE_PAGE, paths, imageArea: 0 };
}

export function symbolBox(symbol: PlacedSymbol): SampleBox {
  const rect = boundsOfPaths(symbolPaths(symbol));
  const pad = 2;
  return pageToPercent(
    { x: rect.x - pad, y: rect.y - pad, w: rect.w + pad * 2, h: rect.h + pad * 2 },
    SAMPLE_PAGE.width,
    SAMPLE_PAGE.height,
  );
}

/** The first upright GPO. That is the sample a user would box. */
export function gpoSampleBox(): SampleBox {
  const first = sampleSymbols().find(symbol => symbol.id === "g1");
  if (!first) throw new Error("Sample plan is missing the first GPO.");
  return symbolBox(first);
}

/** GPOs that should be found when the sample is outside the title block. */
export function gpoTruth(): SampleBox[] {
  return sampleSymbols().filter(symbol => symbol.kind === "gpo" && !symbol.titleBlock).map(symbolBox);
}

export function scoreHits(
  hits: SampleBox[],
  truth: SampleBox[],
  maxCenterPercent = 2.2,
): { precision: number; recall: number; tp: number; fp: number; fn: number } {
  const used = new Set<number>();
  let tp = 0;
  for (const hit of hits) {
    const hx = hit.x + hit.w / 2;
    const hy = hit.y + hit.h / 2;
    let best = -1;
    let bestD = maxCenterPercent;
    truth.forEach((box, index) => {
      if (used.has(index)) return;
      const d = Math.hypot(hx - (box.x + box.w / 2), hy - (box.y + box.h / 2));
      if (d <= bestD) {
        bestD = d;
        best = index;
      }
    });
    if (best >= 0) {
      used.add(best);
      tp += 1;
    }
  }
  const fp = hits.length - tp;
  const fn = truth.length - tp;
  return {
    tp,
    fp,
    fn,
    precision: tp + fp === 0 ? 0 : tp / (tp + fp),
    recall: tp + fn === 0 ? 0 : tp / (tp + fn),
  };
}

/** Vector PDF of the same sheet, for the MuPDF extraction check. */
export async function buildSamplePlanPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([SAMPLE_PAGE.width, SAMPLE_PAGE.height]);
  for (const path of sampleDrawing().paths) {
    for (let i = 1; i < path.points.length; i += 1) {
      const from = path.points[i - 1];
      const to = path.points[i];
      page.drawLine({
        start: { x: from.x, y: SAMPLE_PAGE.height - from.y },
        end: { x: to.x, y: SAMPLE_PAGE.height - to.y },
        thickness: 0.7,
        color: rgb(0, 0, 0),
      });
    }
  }
  return doc.save();
}

/** Draw the sheet into a grayscale buffer. Ink is black on white. */
export function rasterizeSample(scale = 0.55): { gray: Uint8Array; width: number; height: number } {
  const width = Math.round(SAMPLE_PAGE.width * scale);
  const height = Math.round(SAMPLE_PAGE.height * scale);
  const gray = new Uint8Array(width * height);
  gray.fill(255);
  const drawing = sampleDrawing();
  for (const path of drawing.paths) {
    for (let i = 1; i < path.points.length; i += 1) {
      stroke(
        gray,
        width,
        height,
        path.points[i - 1].x * scale,
        path.points[i - 1].y * scale,
        path.points[i].x * scale,
        path.points[i].y * scale,
      );
    }
  }
  return { gray, width, height };
}

function stroke(gray: Uint8Array, width: number, height: number, x0: number, y0: number, x1: number, y1: number) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    gray[y * width + x] = 0;
  }
}

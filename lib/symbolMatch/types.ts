/**
 * One-page symbol match. A boxed sample in, boxes with confidence out.
 *
 * Phase 1 runs in the browser: vector paths, then a raster fallback.
 * Later engines plug in beside these types without changing the takeoff:
 * a per-contractor symbol library, a whole-plan-set run, and a Sydney
 * worker for large sheets. None of those ship in this phase.
 */

/** Percent of the page. Origin is the top-left, y grows downward. */
export interface SampleBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PagePoint {
  x: number;
  y: number;
}

export interface DrawnPath {
  points: PagePoint[];
  kind: "stroke" | "fill";
}

export interface PageDrawing {
  width: number;
  height: number;
  /** Page points, y down, matching the preview. */
  paths: DrawnPath[];
  /** Area of embedded images, in page points squared. */
  imageArea: number;
}

export type SymbolRotation = 0 | 90 | 180 | 270;

export interface SymbolHit {
  box: SampleBox;
  confidence: number;
  rotation: SymbolRotation;
  mirrored: boolean;
}

export type MatchEngineId = "vector" | "raster";

export interface MatchResult {
  engine: MatchEngineId;
  hits: SymbolHit[];
  pageWidth: number;
  pageHeight: number;
}

/**
 * Phase 2. A contractor's own symbol, taught from confirmed samples.
 * Crops, outlines and fingerprints stay with that contractor.
 */
export interface SymbolLibraryRecord {
  id: string;
  tenantId: string;
  group: string;
  fingerprint: string;
}

/**
 * Phase 2. The same sample run across every page of a set, off the device.
 */
export interface PlanSetMatchRequest {
  pageCount: number;
  sample: SampleBox;
  sourcePage: number;
}

export interface SymbolMatchEngine {
  id: MatchEngineId | "library" | "server";
  match(drawing: PageDrawing, sample: SampleBox): SymbolHit[];
}

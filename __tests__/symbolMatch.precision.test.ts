import { describe, expect, it } from "vitest";
import { rasterMatch } from "../lib/symbolMatch/rasterMatch";
import { gpoSampleBox, gpoTruth, rasterizeSample, sampleDrawing, scoreHits, symbolBox } from "../lib/symbolMatch/samplePlan";
import { vectorMatch } from "../lib/symbolMatch/vectorMatch";

function report(engine: string, score: { precision: number; recall: number; tp: number; fp: number; fn: number }) {
  const line = [
    `symbol-match ${engine}`,
    `precision=${score.precision.toFixed(3)}`,
    `recall=${score.recall.toFixed(3)}`,
    `tp=${score.tp}`,
    `fp=${score.fp}`,
    `fn=${score.fn}`,
  ].join(" ");
  console.log(line);
  return line;
}

describe("symbol match on the sample electrical plan", () => {
  it("reports vector precision and recall, and ignores the title-block copy and other symbols", () => {
    const drawing = sampleDrawing();
    const hits = vectorMatch(drawing, gpoSampleBox());
    const score = scoreHits(hits.map(hit => hit.box), gpoTruth());
    report("vector", score);
    expect(score.precision).toBeGreaterThanOrEqual(0.9);
    expect(score.recall).toBeGreaterThanOrEqual(0.9);
    expect(score.tp).toBe(12);
    const legend = symbolBox({
      id: "legend-gpo",
      kind: "gpo",
      center: { x: 760, y: 540 },
      rotation: 0,
      mirrored: false,
      titleBlock: true,
    });
    const legendCenter = { x: legend.x + legend.w / 2, y: legend.y + legend.h / 2 };
    expect(hits.some(hit => Math.hypot(hit.box.x + hit.box.w / 2 - legendCenter.x, hit.box.y + hit.box.h / 2 - legendCenter.y) < 2)).toBe(false);
  });

  it("reports raster precision and recall for the same sheet", () => {
    const image = rasterizeSample(0.7);
    const hits = rasterMatch(image.gray, image.width, image.height, gpoSampleBox());
    const score = scoreHits(hits.map(hit => hit.box), gpoTruth(), 3.5);
    report("raster", score);
    expect(score.precision).toBeGreaterThanOrEqual(0.9);
    expect(score.recall).toBeGreaterThanOrEqual(0.9);
  });
});

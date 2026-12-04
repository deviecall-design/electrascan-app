/**
 * @vitest-environment node
 */
import { describe, expect, it } from "vitest";
import { extractPage } from "../lib/symbolMatch/extract";
import { buildSamplePlanPdf, gpoSampleBox, gpoTruth, scoreHits } from "../lib/symbolMatch/samplePlan";
import { vectorMatch } from "../lib/symbolMatch/vectorMatch";

describe("symbol match on a vector PDF", () => {
  it("reports precision and recall after MuPDF reads the page paths", async () => {
    const pdf = await buildSamplePlanPdf();
    const extracted = extractPage(pdf, 0);
    const hits = vectorMatch(extracted.drawing, gpoSampleBox());
    const score = scoreHits(hits.map(hit => hit.box), gpoTruth(), 3);
    const line = [
      "symbol-match vector-pdf",
      `precision=${score.precision.toFixed(3)}`,
      `recall=${score.recall.toFixed(3)}`,
      `tp=${score.tp}`,
      `fp=${score.fp}`,
      `fn=${score.fn}`,
      `paths=${extracted.drawing.paths.length}`,
    ].join(" ");
    console.log(line);
    expect(extracted.drawing.width).toBeGreaterThan(800);
    expect(extracted.gray.length).toBe(extracted.pixelWidth * extracted.pixelHeight);
    expect(score.precision).toBeGreaterThanOrEqual(0.9);
    expect(score.recall).toBeGreaterThanOrEqual(0.9);
  }, 30000);
});

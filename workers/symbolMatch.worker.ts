/**
 * Symbol search off the main thread.
 * MuPDF reads the page here. Matching never runs on the UI thread.
 */

import "./mupdfWasm";
import { extractPage } from "../lib/symbolMatch/extract";
import { matchOnPage } from "../lib/symbolMatch/matchPage";
import type { SampleBox } from "../lib/symbolMatch/types";

interface MatchRequest {
  id: number;
  pdf: ArrayBuffer;
  pageIndex: number;
  sample: SampleBox;
}

self.onmessage = (event: MessageEvent<MatchRequest>) => {
  if (event.data.id == null) return;
  const { id, pdf, pageIndex, sample } = event.data;
  try {
    const extracted = extractPage(new Uint8Array(pdf), pageIndex);
    const result = matchOnPage(extracted.drawing, sample, {
      gray: extracted.gray,
      width: extracted.pixelWidth,
      height: extracted.pixelHeight,
    });
    self.postMessage({ id, success: true, result });
  } catch (error) {
    self.postMessage({
      id,
      success: false,
      error: error instanceof Error ? error.message : "Search failed",
    });
  }
};

self.postMessage({ id: -1, success: true, result: { ready: true } });

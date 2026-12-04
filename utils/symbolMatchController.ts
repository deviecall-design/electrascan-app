/**
 * Promise wrapper for the symbol-match worker.
 * The PDF bytes are copied so the preview can keep its own buffer.
 */

import type { MatchResult, SampleBox } from "../lib/symbolMatch/types";
import SymbolMatchWorker from "../workers/symbolMatch.worker?worker";

interface WorkerResponse {
  id: number;
  success: boolean;
  result?: MatchResult;
  error?: string;
}

let worker: Worker | null = null;
let requestId = 0;
let ready: Promise<void> | null = null;
let markReady: (() => void) | null = null;
const pending = new Map<number, { resolve: (result: MatchResult) => void; reject: (error: Error) => void }>();

function failAll(message: string) {
  pending.forEach(waiting => waiting.reject(new Error(message)));
  pending.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  ready = new Promise(resolve => { markReady = resolve; });
  worker = new SymbolMatchWorker();
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    if (event.data.id === -1 && event.data.result && (event.data.result as { ready?: boolean }).ready) {
      markReady?.();
      return;
    }
    const waiting = pending.get(event.data.id);
    if (!waiting) return;
    pending.delete(event.data.id);
    if (event.data.success && event.data.result) waiting.resolve(event.data.result);
    else waiting.reject(new Error(event.data.error || "Search failed"));
  };
  worker.onerror = () => failAll("ElectraScan could not search this page.");
  return worker;
}

export function matchSymbols(pdf: ArrayBuffer, pageIndex: number, sample: SampleBox): Promise<MatchResult> {
  const id = requestId;
  requestId += 1;
  const copy = pdf.slice(0);
  const current = getWorker();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);
      reject(new Error("ElectraScan could not search this page."));
    }, 20000);
    const finish = (result: MatchResult) => {
      clearTimeout(timer);
      resolve(result);
    };
    const fail = (error: Error) => {
      clearTimeout(timer);
      reject(error);
    };
    pending.set(id, { resolve: finish, reject: fail });
    ready?.then(() => {
      if (!pending.has(id)) return;
      current.postMessage({ id, pdf: copy, pageIndex, sample }, [copy]);
    }).catch(error => fail(error instanceof Error ? error : new Error("ElectraScan could not search this page.")));
  });
}

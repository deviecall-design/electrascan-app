export type { MatchResult, SampleBox, SymbolHit, SymbolLibraryRecord, PlanSetMatchRequest } from "./types";
export { matchOnPage, pageIsVector } from "./matchPage";
export { vectorMatch } from "./vectorMatch";
export { rasterMatch } from "./rasterMatch";
export { applyMeasuredMatches, marksFromHits, keptMatchCount } from "./apply";

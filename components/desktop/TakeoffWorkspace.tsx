import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, Plus } from "lucide-react";
import { C, FONT, RADIUS } from "./tokens";
import { Card } from "../ui/anthropic";
import { GhostButton, PrimaryButton } from "../ui/anthropic/Button";
import SourcePlanPreview from "../SourcePlanPreview";
import PlanViewport from "./PlanViewport";
import SymbolMatchControls from "./SymbolMatchControls";
import { fetchMyMembership, fetchRateLibrary, type RateRow } from "../../services/supabaseData";
import { isMeasuredItem, type StoredDetectedItem } from "../../lib/scanRecord";
import { computeQuoteTotals } from "../../lib/quoteTotals";
import { formatMoney } from "../../lib/money";
import {
  GROUP_LABEL,
  GROUP_ORDER,
  STATUS_LABEL,
  addSymbol,
  canSendQuote,
  formatVerified,
  setItemQty,
  setStatus,
  verifiedPercent,
  type TakeoffGroupId,
} from "../../lib/takeoff";
import { loadAssemblies, loadLabourRate, type Assembly } from "../../lib/assemblies";
import { loadLabourCard } from "../../lib/labourRates";
import { priceItem } from "../../lib/quoteSource";
import { loadPriceList } from "../../lib/contractorPrices";
import { takeoffRundown } from "../../lib/takeoffRundown";
import { legendFlags } from "../../lib/legendMatch";
import { jumpToQaLine, qaLineDomId, runPreQuoteQa } from "../../lib/preQuoteQa";
import PreQuoteQaPanel from "./PreQuoteQaPanel";
import { scanRecap, type DetectionCorrection } from "../../lib/reviewQueue";
import { recallPlanContext } from "../../lib/planContext";
import ConfidenceReviewQueue from "./ConfidenceReviewQueue";
import { authIsDisabled } from "../../lib/authMode";
import { canApproveMeasuredCounts, confirmTakeoffItem } from "../../lib/countApproval";
import { applyMeasuredMatches } from "../../lib/symbolMatch/apply";
import type { SampleBox, SymbolHit } from "../../lib/symbolMatch/types";
import { matchSymbols } from "../../utils/symbolMatchController";
import { isPdfFile } from "../../lib/planPage";
import { publicScanFailure } from "../../lib/scanFailure";

/** Slate that stays above 4.5:1 for white symbol text when a hit is rejected. */
const REJECTED_MARK = "#475569";

export default function TakeoffWorkspace({
  items,
  file,
  fileName,
  planState = "idle",
  onPlanFile,
  marginPct,
  minVerifiedPct,
  onChange,
  onNext,
  onBack,
  showContinue = true,
  saveError = null,
  onRetrySave,
}: {
  items: StoredDetectedItem[];
  file: File | null;
  fileName?: string;
  planState?: "idle" | "loading" | "missing" | "ready";
  onPlanFile?: (file: File) => void;
  marginPct: number;
  minVerifiedPct: number | null;
  onChange: (items: StoredDetectedItem[]) => void;
  onNext?: () => void;
  onBack?: () => void;
  showContinue?: boolean;
  /** Persisted takeoff write failed. Shown beside the lines, not only above the page. */
  saveError?: string | null;
  onRetrySave?: () => void;
}) {
  const [rates, setRates] = useState<RateRow[]>([]);
  const [ratesState, setRatesState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [addGroup, setAddGroup] = useState<TakeoffGroupId | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [priceDraft, setPriceDraft] = useState<Record<number, string>>({});
  const [findMode, setFindMode] = useState(false);
  const [rejectGroup, setRejectGroup] = useState(false);
  const [planPage, setPlanPage] = useState(0);
  const [matchStatus, setMatchStatus] = useState<"idle" | "searching" | "ready" | "error">("idle");
  const [matchMessage, setMatchMessage] = useState("");
  const [hits, setHits] = useState<Array<SymbolHit & { id: number; rejected: boolean }>>([]);
  const [threshold, setThreshold] = useState(0.65);
  const [draftBox, setDraftBox] = useState<SampleBox | null>(null);
  const [matchTarget, setMatchTarget] = useState("new:gpo");
  const [actorRole, setActorRole] = useState("member");
  const [gateNote, setGateNote] = useState<string | null>(null);
  const [rowBlock, setRowBlock] = useState<{ id: number; message: string } | null>(null);
  const drawRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const planPageRef = useRef(0);
  const planRef = useRef<HTMLDivElement>(null);
  const addButtonRefs = useRef<Partial<Record<TakeoffGroupId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await fetchRateLibrary();
        if (cancelled) return;
        if (Array.isArray(result?.data)) setRates(result.data as RateRow[]);
        setRatesState("ready");
      } catch {
        if (!cancelled) setRatesState("unavailable");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (addGroup) planRef.current?.focus();
  }, [addGroup]);

  useEffect(() => {
    if (findMode) planRef.current?.scrollIntoView({ block: "center" });
  }, [findMode]);

  useEffect(() => {
    let cancelled = false;
    if (authIsDisabled()) return undefined;
    try {
      void Promise.resolve(fetchMyMembership()).then(result => {
        const role = (result?.data as { role?: string } | null)?.role;
        if (!cancelled && role) setActorRole(role);
      }).catch(() => undefined);
    } catch {
      /* A missing membership must not take the takeoff down. */
    }
    return () => { cancelled = true; };
  }, []);

  const assemblies = loadAssemblies();
  const labourRate = loadLabourRate();
  const priceList = loadPriceList();
  const rundown = useMemo(
    () => takeoffRundown(items, rates, assemblies, labourRate, priceList, loadLabourCard()),
    [items, rates, assemblies, labourRate, priceList],
  );
  const priced = useMemo(() => rundown.groups.flatMap(group => group.rows.map(row => ({
    ...row.item,
    unitPrice: row.quote.sellUnit,
    materialUnit: row.quote.materialUnit,
    labourUnit: row.quote.labourUnit,
  }))), [rundown]);
  const plan = recallPlanContext(fileName);
  const flags = legendFlags([...(plan?.legend ?? []), ...(plan?.schedules ?? [])], priced);
  const recap = scanRecap(priced, { pageCount: plan?.pageCount, flags });
  const preQuoteQa = useMemo(
    () => runPreQuoteQa(priced, { rates, assemblies }),
    [priced, rates, assemblies],
  );
  const totals = useMemo(() => computeQuoteTotals(rundown.total, marginPct), [rundown.total, marginPct]);
  const verified = verifiedPercent(priced);
  const sendable = canSendQuote(priced, minVerifiedPct);
  const selected = priced.find(item => item.id === selectedId) ?? null;

  function commit(next: StoredDetectedItem[]) {
    onChange(next.map(item => {
      const quote = priceItem(item, rates, assemblies, labourRate, priceList, loadLabourCard());
      return { ...item, unitPrice: quote.sellUnit, materialUnit: quote.materialUnit, labourUnit: quote.labourUnit };
    }));
  }

  function placeAt(x: number, y: number) {
    if (!addGroup) return;
    const next = addSymbol(priced, addGroup, { x, y }, rates);
    const added = next[next.length - 1];
    commit(next);
    setSelectedId(added.id);
    setAddGroup(null);
  }

  function cancelAdd() {
    const id = addGroup;
    setAddGroup(null);
    if (id) addButtonRefs.current[id]?.focus();
  }

  const approver = canApproveMeasuredCounts(actorRole);
  const pendingMeasured = priced.filter(item => item.measured && item.countApproval !== "approved" && item.status !== "rejected").length;

  const onPageChange = useCallback((index: number) => {
    if (planPageRef.current !== index) {
      planPageRef.current = index;
      setPlanPage(index);
      setHits([]);
      setDraftBox(null);
      setMatchStatus("idle");
      setMatchMessage("");
      return;
    }
    setPlanPage(index);
  }, []);

  function confirmItem(id: number) {
    const result = confirmTakeoffItem(priced, id, actorRole);
    if (!result.allowed) {
      const message = result.reason === "approval"
        ? "A director or office admin approves measured counts."
        : "This line could not be confirmed. Refresh the takeoff and try again.";
      setRowBlock({ id, message });
      setGateNote(result.reason === "approval" ? message : null);
      return;
    }
    setRowBlock(current => (current?.id === id ? null : current));
    setGateNote(null);
    commit(result.items);
  }

  function toggleFind() {
    setFindMode(current => !current);
    setRejectGroup(false);
    setAddGroup(null);
    setPlanOpen(true);
    setDraftBox(null);
  }

  function sheetPercent(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(100, Math.max(0, ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 100));
    const y = Math.min(100, Math.max(0, ((event.clientY - rect.top) / Math.max(rect.height, 1)) * 100));
    return { x, y };
  }

  function onSheetPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    if (!findMode && !rejectGroup && !addGroup) return;
    const point = sheetPercent(event);
    drawRef.current = { x: point.x, y: point.y, px: event.clientX, py: event.clientY };
    if (!findMode && !rejectGroup) return;
    event.stopPropagation();
    setDraftBox({ x: point.x, y: point.y, w: 0, h: 0 });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onSheetPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const start = drawRef.current;
    if (!start) return;
    const point = sheetPercent(event);
    setDraftBox({
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x),
      h: Math.abs(point.y - start.y),
    });
  }

  function onSheetPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const start = drawRef.current;
    drawRef.current = null;
    if (!start) return;
    const point = sheetPercent(event);
    const moved = Math.hypot(event.clientX - start.px, event.clientY - start.py);
    if (addGroup && !findMode && !rejectGroup) {
      if (moved < 12) placeAt(Math.min(96, Math.max(4, point.x)), Math.min(96, Math.max(4, point.y)));
      return;
    }
    const box: SampleBox = {
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x),
      h: Math.abs(point.y - start.y),
    };
    setDraftBox(null);
    if (moved < 12 || box.w < 0.4 || box.h < 0.4) return;
    if (rejectGroup) {
      setHits(current => current.map(hit => {
        const cx = hit.box.x + hit.box.w / 2;
        const cy = hit.box.y + hit.box.h / 2;
        const inside = cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h;
        return inside ? { ...hit, rejected: true } : hit;
      }));
      return;
    }
    void runSearch(box);
  }

  async function runSearch(box: SampleBox) {
    if (!file || !isPdfFile(file)) {
      setMatchStatus("error");
      setMatchMessage("Find all like this reads a PDF plan.");
      return;
    }
    setMatchStatus("searching");
    setMatchMessage("Searching this page…");
    setHits([]);
    try {
      const bytes = await file.arrayBuffer();
      const result = await matchSymbols(bytes, planPage, box);
      const next = result.hits.map((hit, index) => ({ ...hit, id: index, rejected: false }));
      setHits(next);
      setMatchStatus("ready");
      const visible = next.filter(hit => hit.confidence >= threshold).length;
      setMatchMessage(visible === 0
        ? "ElectraScan found no similar symbols in that box. Draw it a little tighter around the symbol."
        : `ElectraScan found ${visible} similar symbols.`);
    } catch {
      setMatchStatus("error");
      setMatchMessage("ElectraScan could not search this page. Draw the box again.");
    }
  }

  const visibleHits = hits.filter(hit => hit.confidence >= threshold);
  const keptHits = visibleHits.filter(hit => !hit.rejected);

  function keepMatches() {
    if (keptHits.length === 0) return;
    const [kind, value] = matchTarget.split(":");
    const target = kind === "existing"
      ? { kind: "existing" as const, id: Number(value) }
      : { kind: "new" as const, group: (value || "gpo") as TakeoffGroupId };
    commit(applyMeasuredMatches(priced, { target, hits: keptHits, pageIndex: planPage, rates }));
    setHits([]);
    setMatchStatus("idle");
    setFindMode(false);
    setMatchMessage(`${keptHits.length} symbols kept. The count stays pending until a director or office admin approves it.`);
    setGateNote("A director or office admin approves measured counts.");
  }

  function toggleKeptMark(itemId: number, index: number) {
    commit(priced.map(item => {
      if (item.id !== itemId || !item.marks?.[index] || item.marks[index].source !== "match") return item;
      const marks = item.marks.map((mark, markIndex) => (
        markIndex === index ? { ...mark, rejected: !mark.rejected } : mark
      ));
      return { ...item, marks, qty: marks.filter(mark => !mark.rejected).length };
    }));
  }

  function onWorkspaceKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      if (findMode || rejectGroup) {
        event.preventDefault();
        setFindMode(false);
        setRejectGroup(false);
        setDraftBox(null);
        return;
      }
      if (addGroup) {
        event.preventDefault();
        cancelAdd();
        return;
      }
      if (selectedId != null) {
        event.preventDefault();
        setSelectedId(null);
      }
      return;
    }
    if (event.key === "Enter" && addGroup && event.target === planRef.current) {
      event.preventDefault();
      placeAt(50, 50);
    }
  }

  const addHint = addGroup
    ? `Tap the plan to add a ${GROUP_LABEL[addGroup].replace(/s$/, "").toLowerCase()}, or press Enter. Escape cancels.`
    : "Pinch to zoom. Tap a symbol to select it.";

  const planVisible = planOpen || addGroup != null || findMode;

  function assignAssembly(itemId: number, assembly: Assembly) {
    commit(priced.map(row => row.id === itemId ? {
      ...row,
      manualPrice: true,
      rateCode: "",
      unitPrice: assembly.sellPrice,
      group: row.group,
    } : row));
  }

  function assignRate(itemId: number, code: string) {
    commit(priced.map(row => row.id === itemId ? { ...row, manualPrice: false, rateCode: code } : row));
  }

  function assignTypedPrice(itemId: number) {
    const amount = Number(priceDraft[itemId]);
    if (!(amount > 0)) return;
    commit(priced.map(row => row.id === itemId ? { ...row, manualPrice: true, rateCode: "", unitPrice: amount } : row));
  }

  const planCard = (
    <Card style={{ padding: 0 }}>
      <div className="es-plan-toolbar" style={{ padding: "10px 14px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontFamily: FONT.heading, fontSize: 13, fontWeight: 600 }}>Plan</span>
        <span style={{ fontSize: 12, color: C.textMuted }}>{addHint}</span>
      </div>
      <PlanViewport panEnabled={!findMode && !rejectGroup}>
      <div
        ref={planRef}
        className="es-plan-canvas"
        role="group"
        tabIndex={addGroup ? 0 : -1}
        aria-label={findMode ? "Plan. Drag a box around one symbol." : addGroup ? `Plan, placing ${GROUP_LABEL[addGroup]}. Enter places the symbol. Escape cancels.` : "Plan"}
        style={{ position: "relative", background: C.bgSoft }}
      >
        <SourcePlanPreview
          file={file}
          fileName={fileName}
          onPageChange={onPageChange}
          onSheetPointerDown={onSheetPointerDown}
          onSheetPointerMove={onSheetPointerMove}
          onSheetPointerUp={onSheetPointerUp}
          overlay={(
            <>
              {priced.flatMap(item => (item.marks ?? []).map((mark, index) => {
                const active = selectedId === item.id;
                const rejected = item.status === "rejected" || mark.rejected === true;
                const measured = mark.source === "match" && mark.box;
                if (measured && mark.box) {
                  return (
                    <button
                      key={`${item.id}-${index}`}
                      type="button"
                      aria-label={`${item.desc} match ${index + 1}${rejected ? ", dropped" : ""}`}
                      aria-pressed={active}
                      onClick={event => {
                        event.stopPropagation();
                        setSelectedId(item.id);
                        toggleKeptMark(item.id, index);
                      }}
                      style={matchBoxStyle(mark.box, hitTone(mark.confidence ?? item.conf, rejected), rejected)}
                    />
                  );
                }
                if (item.status !== "rejected" && index >= Math.max(item.qty, 0)) return null;
                return (
                  <button
                    key={`${item.id}-${index}`}
                    type="button"
                    aria-label={`${item.desc} symbol ${index + 1}${rejected ? ", rejected" : ""}`}
                    aria-pressed={active}
                    onClick={event => {
                      event.stopPropagation();
                      setSelectedId(item.id);
                    }}
                    style={{
                      position: "absolute",
                      left: `${mark.x}%`,
                      top: `${mark.y}%`,
                      transform: "translate(-50%, -50%)",
                      width: 44,
                      height: 44,
                      borderRadius: 99,
                      border: `2px solid ${active ? C.orange : rejected ? "#334155" : "#fff"}`,
                      background: rejected ? REJECTED_MARK : active ? C.orange : "#1f56e6",
                      color: "#fff",
                      fontSize: 10,
                      fontWeight: 700,
                      boxShadow: active ? "0 0 0 4px rgba(31,86,230,0.25)" : "0 1px 3px rgba(15,23,42,0.25)",
                    }}
                  >
                    {item.symbol.slice(0, 3)}
                  </button>
                );
              }))}
              {visibleHits.map(hit => (
                <button
                  key={`hit-${hit.id}`}
                  type="button"
                  aria-pressed={hit.rejected}
                  aria-label={hit.rejected ? "Dropped match. Tap to keep it." : `Similar symbol, ${Math.round(hit.confidence * 100)} percent. Tap to drop it.`}
                  onClick={event => {
                    event.stopPropagation();
                    setHits(current => current.map(row => row.id === hit.id ? { ...row, rejected: !row.rejected } : row));
                  }}
                  style={matchBoxStyle(hit.box, hitTone(hit.confidence, hit.rejected), hit.rejected)}
                />
              ))}
              {draftBox && draftBox.w > 0 && draftBox.h > 0 && (
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    left: `${draftBox.x}%`,
                    top: `${draftBox.y}%`,
                    width: `${draftBox.w}%`,
                    height: `${draftBox.h}%`,
                    border: `2px solid ${rejectGroup ? "#b45309" : C.orange}`,
                    background: rejectGroup ? "rgba(180,83,9,0.12)" : "rgba(31,86,230,0.12)",
                    pointerEvents: "none",
                  }}
                />
              )}
            </>
          )}
        />
      </div>
      </PlanViewport>
      {(file || findMode) && (
        <SymbolMatchControls
          active={findMode}
          status={matchStatus}
          message={matchMessage}
          threshold={threshold}
          kept={keptHits.length}
          rejectGroup={rejectGroup}
          lines={[
            ...GROUP_ORDER.filter(id => id !== "other").map(id => ({
              id: `new:${id}`,
              label: `New ${GROUP_LABEL[id].replace(/s$/, "")} line`,
            })),
            ...priced.filter(item => item.status !== "rejected").map(item => ({
              id: `existing:${item.id}`,
              label: item.desc,
            })),
          ]}
          target={matchTarget}
          canKeep={keptHits.length > 0}
          onToggle={toggleFind}
          onThreshold={value => {
            setThreshold(value);
            if (matchStatus === "ready") {
              const count = hits.filter(hit => hit.confidence >= value && !hit.rejected).length;
              setMatchMessage(`ElectraScan found ${count} similar symbols.`);
            }
          }}
          onToggleRejectGroup={() => setRejectGroup(current => !current)}
          onKeepAll={() => setHits(current => current.map(hit => (
            hit.confidence >= threshold ? { ...hit, rejected: false } : hit
          )))}
          onTarget={setMatchTarget}
          onKeep={keepMatches}
        />
      )}
      {selected && (
        <div className="es-plan-actions">
          <LineConfirm item={selected} approver={approver} place="on the plan" onConfirm={confirmItem} />
          <button type="button" aria-label={`Reject ${selected.desc} on the plan`} onClick={() => commit(setStatus(priced, selected.id, "rejected"))} style={actionStyle(C.textMuted, true)}>Reject</button>
        </div>
      )}
    </Card>
  );

  return (
    <div className="es-takeoff anim-in" role="region" aria-label="Takeoff" onKeyDown={onWorkspaceKeyDown}>
      <div className="es-takeoff-panel">
      <Card style={{ padding: 16 }}>
        <section>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontFamily: FONT.heading, fontSize: 18 }}>Scanned items</h2>
          <span role="status" style={{ fontFamily: FONT.heading, fontSize: 13, fontWeight: 600, color: C.orange }}>{formatVerified(priced)}</span>
        </div>
        <div className="es-stat-grid" style={{ margin: "12px 0" }}>
          <SummaryStat label="Items scanned" value={String(rundown.scanned)} />
          <SummaryStat label="Priced" value={String(rundown.priced)} />
          <SummaryStat label="Not priced" value={String(rundown.unpriced)} tone={rundown.unpriced > 0 ? C.amber : C.green} />
          <SummaryStat label="Total" value={formatMoney(rundown.total, { gst: "ex" })} />
        </div>
        <p style={{ margin: "0 0 12px", color: C.textMuted, fontSize: 13 }}>
          A line is priced when it has an assembly, a rate code, or a price. Rejected hits stay off the quote.
        </p>
        <PreQuoteQaPanel
          result={preQuoteQa}
          onJumpToLine={id => {
            setSelectedId(id);
            jumpAfterPaint(id);
          }}
        />
        {ratesState === "loading" && (
          <p role="status" style={{ margin: "0 0 12px", color: C.textMuted, fontSize: 13 }}>Checking the rate library…</p>
        )}
        {ratesState === "unavailable" && (
          <p role="status" style={{ margin: "0 0 12px", color: C.textMuted, fontSize: 13 }}>
            Rate library is unavailable. Prices already on these lines stay as saved.
          </p>
        )}
        {minVerifiedPct != null && !sendable && (
          <p role="status" style={{ margin: "0 0 12px", color: C.amber, fontSize: 13 }}>
            This workspace asks for {minVerifiedPct}% verified before a quote can be sent. This takeoff is {verified}%.
          </p>
        )}
        {pendingMeasured > 0 && (
          <p role="status" style={{ margin: "0 0 12px", color: C.amber, fontSize: 13 }}>
            {pendingMeasured} measured {pendingMeasured === 1 ? "count is" : "counts are"} waiting for a director or office admin.
            {gateNote ? ` ${gateNote}` : ""}
          </p>
        )}
        {saveError && (
          <div role="alert" style={{ margin: "0 0 12px", padding: 12, borderRadius: 10, background: C.redSoft, border: `1px solid ${C.red}` }}>
            <div style={{ fontWeight: 700, color: C.red }}>This confirmation was not saved.</div>
            <p style={{ margin: "6px 0 0", color: C.text, fontSize: 13 }}>
              {publicScanFailure(saveError, "This takeoff could not be saved. Try again in a moment.")}
            </p>
            {onRetrySave && (
              <button type="button" onClick={onRetrySave} style={{ ...actionStyle(C.orange), marginTop: 8 }}>
                Try saving again
              </button>
            )}
          </div>
        )}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          {GROUP_ORDER.filter(id => id !== "other").map(id => (
            <button
              key={id}
              ref={node => { addButtonRefs.current[id] = node; }}
              type="button"
              aria-pressed={addGroup === id}
              aria-label={`Add ${GROUP_LABEL[id]}`}
              onClick={() => setAddGroup(current => (current === id ? null : id))}
              style={{
                minHeight: 44,
                borderRadius: 999,
                padding: "0 10px",
                border: `1px solid ${addGroup === id ? C.orange : C.border}`,
                background: addGroup === id ? C.orangeSoft : C.bgCard,
                color: C.text,
                fontSize: 12,
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              <Plus size={12} aria-hidden="true" /> {GROUP_LABEL[id]}
            </button>
          ))}
        </div>
        <ConfidenceReviewQueue
          items={priced.filter(item => !item.measured)}
          flags={flags}
          onConfirm={(item, correction) => { void storeCorrection(correction); commit(setStatus(priced, item.id, "confirmed")); }}
          onReject={(item, correction) => { void storeCorrection(correction); commit(setStatus(priced, item.id, "rejected")); }}
          onFix={(item, correction) => {
            void storeCorrection(correction);
            commit(priced.map(row => row.id === item.id ? { ...row, desc: correction.correctedDesc, qty: correction.correctedQty, status: "confirmed" as const } : row));
          }}
        />
        {rundown.gaps.length > 0 && (
          <section aria-label="Not priced" style={{ border: `1px solid ${C.amber}`, borderRadius: RADIUS.lg, padding: 12, marginBottom: 16, background: C.amberSoft }}>
            <h3 style={{ margin: "0 0 4px", fontSize: 16 }}>Not priced</h3>
            <p style={{ margin: "0 0 10px", color: C.textMuted, fontSize: 13 }}>
              These lines have no assembly, rate, or price. Assign one and they join the quote.
            </p>
            {rundown.gaps.map(row => (
              <div key={row.item.id} style={{ padding: "10px 0", borderTop: `1px solid ${C.border}` }}>
                <div style={{ fontWeight: 700 }}>{row.item.desc}</div>
                <div style={{ fontSize: 13, color: C.textMuted }}>Qty {row.item.qty} · {row.category}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                  <select
                    aria-label={`Assembly for ${row.item.desc}`}
                    defaultValue=""
                    onChange={event => {
                      const assembly = assemblies.find(candidate => candidate.id === event.target.value);
                      if (assembly) assignAssembly(row.item.id, assembly);
                    }}
                    style={fieldStyle}
                  >
                    <option value="">Assign assembly</option>
                    {assemblies.map(assembly => <option key={assembly.id} value={assembly.id}>{assembly.name}</option>)}
                  </select>
                  <select
                    aria-label={`Rate for ${row.item.desc}`}
                    defaultValue=""
                    onChange={event => { if (event.target.value) assignRate(row.item.id, event.target.value); }}
                    style={fieldStyle}
                  >
                    <option value="">Assign rate</option>
                    {rates.map(rate => <option key={rate.code} value={rate.code}>{rate.code} · {rate.description}</option>)}
                  </select>
                  <input
                    aria-label={`Price for ${row.item.desc}`}
                    inputMode="decimal"
                    placeholder="Price"
                    value={priceDraft[row.item.id] ?? ""}
                    onChange={event => setPriceDraft(current => ({ ...current, [row.item.id]: event.target.value }))}
                    style={{ ...fieldStyle, width: 110 }}
                  />
                  <button type="button" onClick={() => assignTypedPrice(row.item.id)} style={actionStyle(C.orange)}>Use price</button>
                </div>
              </div>
            ))}
          </section>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {rundown.groups.map(group => (
            <section key={group.category} aria-label={group.category} style={{ border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, overflow: "hidden" }}>
              <div className="es-group-head" style={{ padding: "10px 12px", background: C.bg, display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <div style={{ fontWeight: 700 }}>{group.category}</div>
                <div style={{ fontFamily: FONT.mono, fontWeight: 700 }}>{formatMoney(group.total, { gst: "ex" })}</div>
              </div>
              {group.rows.map(row => {
                const item = row.item;
                const active = selectedId === item.id;
                const rejected = item.status === "rejected";
                const countId = `takeoff-count-${item.id}`;
                return (
                  <div
                    key={item.id}
                    id={qaLineDomId(item.id)}
                    tabIndex={-1}
                    style={{
                      padding: "10px 12px",
                      borderTop: `1px solid ${C.border}`,
                      background: active ? "#eef3ff" : C.bgCard,
                    }}
                  >
                    <div className="es-item-main" style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => { setSelectedId(item.id); if (file) setPlanOpen(true); }}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          minHeight: 44,
                          textAlign: "left",
                          background: "transparent",
                          color: "inherit",
                          padding: 0,
                        }}
                      >
                        <div style={{ fontWeight: 600, textDecoration: rejected ? "line-through" : "none", overflowWrap: "anywhere" }}>{item.desc}</div>
                        <div style={{ fontSize: 12, color: C.textMuted }}>
                          {item.measured ? "Measured" : STATUS_LABEL[item.status || "ai"]}
                          {item.measured && item.countApproval !== "approved" ? " · Pending approval" : ""}
                          {item.measured && item.countApproval === "approved" ? " · Confirmed" : ""}
                          {item.rateCode ? ` · ${item.rateCode}` : ""}
                          {" · "}
                          {item.qty} × {row.priced ? formatMoney(row.quote.sellUnit, { gst: "ex" }) : "No price"}
                          {row.priced ? ` · ${formatMoney(row.lineTotal, { gst: "ex" })}` : ""}
                          {item.measured && row.quote.source === "price-list" ? " · TLE price and labour" : ""}
                        </div>
                      </button>
                      <label htmlFor={countId} style={{ fontSize: 12, color: C.textMuted, flexShrink: 0 }}>
                        Count
                        <input
                          id={countId}
                          aria-label={`Count for ${item.desc}`}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          readOnly={isMeasuredItem(item)}
                          value={item.qty}
                          onChange={event => commit(setItemQty(priced, item.id, Number(event.target.value)))}
                          style={{ display: "block", width: 88, minHeight: 44, marginTop: 4, borderRadius: 8, border: `1px solid ${C.border}`, padding: "0 8px", fontSize: 16, background: C.bgCard }}
                        />
                      </label>
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                      <LineConfirm item={item} approver={approver} onConfirm={confirmItem} />
                      <button type="button" aria-label={`Reject ${item.desc}`} onClick={() => commit(setStatus(priced, item.id, "rejected"))} style={actionStyle(C.textMuted, true)}>
                        Reject
                      </button>
                    </div>
                    {rowBlock?.id === item.id && (
                      <p role="alert" style={{ margin: "8px 0 0", color: C.red, fontSize: 13 }}>{rowBlock.message}</p>
                    )}
                  </div>
                );
              })}
            </section>
          ))}
          {rundown.groups.length === 0 && (
            <div className="es-empty" role="status" aria-label="No detected items on this scan yet.">
              <p style={{ margin: 0, fontFamily: FONT.heading, fontWeight: 600, color: C.text }}>No detected items on this scan yet.</p>
              <p style={{ margin: "6px 0 0", color: C.textMuted, fontSize: 14 }}>Upload a plan, or add a symbol above, to populate the takeoff.</p>
            </div>
          )}
        </div>
        <div style={{ marginTop: 16, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
          <div style={{ fontSize: 13, color: C.textMuted }}>Takeoff subtotal (ex GST)</div>
          <div style={{ fontFamily: FONT.heading, fontSize: 28, fontWeight: 700, overflowWrap: "anywhere" }}>{formatMoney(totals.subtotal, { gst: "ex" })}</div>
          <p style={{ margin: "8px 0 0", fontSize: 13, color: C.textMuted }}>GST is added on Price &amp; send, on the estimate total.</p>
          <div style={{ marginTop: 8, fontSize: 13, color: C.textMuted }}>{formatVerified(priced)}</div>
          <div style={{ marginTop: 12, fontSize: 13, color: C.textMuted }}>
            <div style={{ fontWeight: 700, color: C.text }}>Scan recap</div>
            <div>{recap.pagesRead == null ? "Pages read were not stored on this scan." : `${recap.pagesRead} pages read.`}</div>
            <div>{recap.detected} items · {recap.confirmed} confirmed · {recap.rejected} rejected · {recap.waiting} still to review.</div>
            {recap.anomalies.length === 0 ? <div>No legend anomalies.</div> : recap.anomalies.slice(0, 6).map(line => <div key={line}>{line}</div>)}
          </div>
          {selected && <p style={{ fontSize: 12, color: C.textMuted }}>Selected: {selected.desc}</p>}
          {showContinue && (
            <div className="es-takeoff-actions" style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
              <PrimaryButton onClick={onNext} icon={<ArrowRight size={16} />}>Build estimate</PrimaryButton>
              <GhostButton onClick={onBack}>Back</GhostButton>
            </div>
          )}
        </div>
        </section>
      </Card>
      </div>
      {!addGroup && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", width: "100%" }}>
          {file ? (
            <>
              <button
                type="button"
                aria-expanded={planOpen}
                onClick={() => setPlanOpen(open => !open)}
                style={{ ...actionStyle(C.text, true), alignSelf: "flex-start" }}
              >
                {planOpen ? "Hide plan" : "View on plan"}
              </button>
              {!findMode && (
                <button type="button" onClick={toggleFind} style={{ ...actionStyle(C.orange), alignSelf: "flex-start" }}>
                  Find all like this
                </button>
              )}
            </>
          ) : (
            <label style={{ display: "flex", flexDirection: "column", gap: 6, width: "100%", fontSize: 14, color: C.textMuted }}>
              {planState === "loading"
                ? "Loading the plan…"
                : "Find all like this needs the plan PDF. Re-upload it and it is kept with this scan."}
              <input
                aria-label="Re-upload the plan"
                type="file"
                accept=".pdf,.png,application/pdf,image/png"
                onChange={event => {
                  const next = event.target.files?.[0];
                  if (next) onPlanFile?.(next);
                  event.target.value = "";
                }}
                style={{ minHeight: 44, maxWidth: "100%", fontSize: 16 }}
              />
            </label>
          )}
        </div>
      )}
      {planVisible && (file || addGroup) ? planCard : null}
    </div>
  );
}

function jumpAfterPaint(id: number) {
  window.requestAnimationFrame(() => {
    jumpToQaLine(id);
  });
}

function storeCorrection(correction: DetectionCorrection) {
  try {
    const saved = JSON.parse(localStorage.getItem("es-corrections") || "[]");
    saved.push(correction);
    localStorage.setItem("es-corrections", JSON.stringify(saved));
  } catch {
    /* ignore */
  }
  fetch("/api/beta/records?kind=corrections", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      item_id: correction.itemId,
      symbol: correction.symbol,
      original_desc: correction.originalDesc,
      original_qty: correction.originalQty,
      corrected_desc: correction.correctedDesc,
      corrected_qty: correction.correctedQty,
      action: correction.action,
    }),
  }).catch(() => undefined);
}

function SummaryStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div style={{ padding: 12, borderRadius: 12, border: `1px solid ${C.border}`, background: C.bgCard }}>
      <div style={{ fontSize: 12, color: C.textMuted }}>{label}</div>
      <div style={{ marginTop: 4, fontSize: 22, fontWeight: 800, color: tone || C.text }}>{value}</div>
    </div>
  );
}

const fieldStyle: React.CSSProperties = {
  minHeight: 44,
  borderRadius: 10,
  border: `1px solid ${C.border}`,
  padding: "0 10px",
  fontSize: 16,
  background: C.bg,
  color: C.text,
};

function hitTone(confidence: number, rejected: boolean): string {
  if (rejected) return "#64748b";
  if (confidence >= 0.9) return "#1f56e6";
  if (confidence >= 0.75) return "#0f766e";
  return "#b45309";
}

function matchBoxStyle(box: { x: number; y: number; w: number; h: number }, color: string, rejected: boolean): React.CSSProperties {
  return {
    position: "absolute",
    left: `${box.x + box.w / 2}%`,
    top: `${box.y + box.h / 2}%`,
    width: `max(44px, ${box.w}%)`,
    height: `max(44px, ${box.h}%)`,
    transform: "translate(-50%, -50%)",
    border: `2px solid ${color}`,
    borderRadius: 6,
    background: rejected ? "rgba(100,116,139,0.18)" : "rgba(31,86,230,0.12)",
    padding: 0,
  };
}

function LineConfirm({
  item,
  approver,
  onConfirm,
  place = "",
}: {
  item: StoredDetectedItem;
  approver: boolean;
  onConfirm: (id: number) => void;
  place?: string;
}) {
  const suffix = place ? ` ${place}` : "";
  const pending = Boolean(item.measured && item.countApproval !== "approved" && item.status !== "rejected");
  if (!pending && item.status === "confirmed") {
    return (
      <span role="status" aria-label={`${item.desc} confirmed${suffix}`} style={confirmedBadge}>
        <Check size={16} aria-hidden="true" />
        Confirmed
      </span>
    );
  }
  const disabled = pending && !approver;
  const text = pending ? (approver ? "Approve count" : "Pending approval") : "Confirm";
  const name = pending
    ? (approver ? `Approve count for ${item.desc}${suffix}` : `Pending approval for ${item.desc}${suffix}`)
    : `Confirm ${item.desc}${suffix}`;
  return (
    <button
      type="button"
      aria-label={name}
      disabled={disabled}
      onClick={() => onConfirm(item.id)}
      style={{ ...actionStyle(C.orange), opacity: disabled ? 0.55 : 1 }}
    >
      {text}
    </button>
  );
}

const confirmedBadge: React.CSSProperties = {
  minHeight: 44,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  borderRadius: 10,
  padding: "0 12px",
  background: C.greenSoft,
  color: C.green,
  border: `1px solid ${C.green}`,
  fontWeight: 700,
  fontSize: 13,
};

function actionStyle(color: string, ghost = false): React.CSSProperties {
  return {
    minHeight: 44,
    borderRadius: 10,
    padding: "0 12px",
    background: ghost ? "#fff" : color,
    color: ghost ? color : "#fff",
    border: `1px solid ${ghost ? C.border : color}`,
    fontWeight: 600,
    fontSize: 13,
  };
}

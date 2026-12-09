import React, { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { C, FONT } from "../components/desktop/tokens";
import { PageHeader, Card, Footer, EmptyState } from "../components/ui/anthropic";
import { GhostButton, PrimaryButton } from "../components/ui/anthropic/Button";
import useSupabaseQuery from "../hooks/useSupabaseQuery";
import { fetchEstimates, fetchRateLibrary, fetchScans, insertScan } from "../services/supabaseData";
import { mapDetectionToQuoteItems } from "../lib/scanQuote";
import { buildScanWrite, type StoredDetectedItem } from "../lib/scanRecord";
import { publicDetectionFailure } from "../lib/detectionCopy";
import { costSplit, type RateLike } from "../lib/takeoff";
import { linesFromDetected, variationProjectKey, type VariationLine } from "../lib/variationDiff";
import { formatGstMoney } from "../lib/estimateTotal";
import { draftInvoice, toMyobCsv, toXeroCsv } from "../lib/invoiceExport";
import { approvalsHref } from "../lib/approvalsLink";
import { persistQuoteFromScan } from "../services/persistQuote";
import { revisionLine, estimateVariance } from "../lib/estimateVariance";
import EstimateVariancePanel from "../components/EstimateVariance";
import {
  VARIATION_STEPS,
  buildVariationJobs,
  variationStepStates,
  type VariationAction,
  type VariationFlow,
  type VariationJob,
  type VariationStepVisual,
} from "../lib/variationFlow";

const TONE: Record<string, { fg: string; bg: string; label: string }> = {
  added: { fg: "#065f46", bg: "#ecfdf5", label: "Added" },
  removed: { fg: "#9f1239", bg: "#fff1f2", label: "Removed" },
  increased: { fg: "#9a3412", bg: "#fffbeb", label: "Changed" },
  decreased: { fg: "#9a3412", bg: "#fffbeb", label: "Changed" },
};

const CHIP: Record<string, { fg: string; bg: string }> = {
  Draft: { fg: "#1e293b", bg: "#f1f5f9" },
  "Ready to submit": { fg: "#1e3a8a", bg: "#eef4ff" },
  "Waiting on builder": { fg: "#9a3412", bg: "#fffbeb" },
  "Re-estimate": { fg: "#9f1239", bg: "#fff1f2" },
  "New estimate": { fg: "#1e3a8a", bg: "#eef4ff" },
  Returned: { fg: "#9f1239", bg: "#fff1f2" },
  Approved: { fg: "#065f46", bg: "#ecfdf5" },
  "Materials sent": { fg: "#065f46", bg: "#ecfdf5" },
  Superseded: { fg: "#1e293b", bg: "#f1f5f9" },
};

interface ChainScan {
  id: string;
  file_name?: string;
  client?: string | null;
  estimate_ref?: string | null;
  revision_of?: string | null;
  started_at?: string | null;
  detected_items?: unknown;
}

function signedEx(amount: number) {
  return `${amount < 0 ? "−" : "+"}${formatGstMoney(Math.abs(amount), "ex")}`;
}

function signedInc(amount: number) {
  if (amount === 0) return formatGstMoney(0, "inc");
  return `${amount < 0 ? "−" : "+"}${formatGstMoney(Math.abs(amount), "inc")}`;
}

export default function VariationReportScreen() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);
  const scansQuery = useSupabaseQuery(fetchScans);
  const estimatesQuery = useSupabaseQuery(fetchEstimates);
  const { data: rates } = useSupabaseQuery(fetchRateLibrary);
  const [addedScans, setAddedScans] = useState<ChainScan[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [noteFor, setNoteFor] = useState<string | null>(null);

  const rateRows = (rates || []) as RateLike[];
  const known = (scansQuery.data as ChainScan[]).filter(scan => linesFromDetected(scan.detected_items, rateRows).length > 0);
  const pool: ChainScan[] = [...known, ...addedScans];
  const jobs = buildVariationJobs(pool, estimatesQuery.data as never[], rateRows);
  const requested = params.get("job");
  const selected = jobs.find(job => job.key === requested) ?? jobs[0] ?? null;
  const latest = selected && selected.versions.length > 1 ? selected.versions[selected.versions.length - 1] : null;

  function selectJob(key: string) {
    const next = new URLSearchParams(params);
    next.set("job", key);
    setParams(next, { replace: true });
  }

  async function onRevisedPlan(file: File) {
    const base = selected?.versions[selected.versions.length - 1]?.scan;
    if (!base) {
      setUploadError("Save a scan before comparing a revised plan.");
      return;
    }
    setBusy(true);
    setUploadError(null);
    try {
      const { detectElectricalComponents } = await import("../analyze_pdf");
      const detected = await detectElectricalComponents(file, "001");
      const items: StoredDetectedItem[] = mapDetectionToQuoteItems(detected.components).map(item => {
        const draft: StoredDetectedItem = {
          ...item,
          status: "ai",
          materialUnit: typeof item.unitPrice === "number" ? item.unitPrice : 0,
          labourUnit: 0,
        };
        const labour = rateRows.length > 0 ? costSplit(draft, rateRows).labour : 0;
        return { ...draft, labourUnit: labour };
      });
      const write = buildScanWrite({
        fileName: file.name,
        client: base.client ?? null,
        stage: "review",
        items,
      });
      const saved = await insertScan(write);
      const savedId = saved.data && typeof saved.data === "object" && "id" in saved.data
        ? String((saved.data as { id?: string }).id || "")
        : "";
      const revisionKey = variationProjectKey(base);
      setAddedScans(prev => [...prev, {
        id: savedId || `local-${Date.now()}`,
        file_name: write.file_name,
        client: write.client,
        revision_of: revisionKey,
        started_at: new Date().toISOString(),
        detected_items: write.detected_items,
      }]);
      selectJob(revisionKey);
      if (saved.error) {
        setUploadError(saved.error.message || "The comparison is on screen. The revised scan was not saved.");
      }
    } catch (err) {
      setUploadError(publicDetectionFailure(err instanceof Error ? err.message : ""));
    } finally {
      setBusy(false);
    }
  }

  async function createNewEstimate(job: VariationJob) {
    const latestVersion = job.versions[job.versions.length - 1];
    const originalRef = job.baseEstimate?.reference || job.baseEstimate?.ref || null;
    const lines = latestVersion?.lines ?? [];
    const subtotal = lines.reduce((sum, line) => sum + line.qty * ((line.materialUnit ?? line.unitPrice) + (line.labourUnit ?? 0)), 0);
    const margin = Number(job.baseEstimate?.margin_pct ?? job.revisedEstimate?.margin_pct ?? 15);
    setBusy(true);
    setUploadError(null);
    const result = await persistQuoteFromScan({
      client: latestVersion?.scan.client || job.title,
      projectName: job.title,
      drawingFile: latestVersion?.scan.file_name || null,
      subtotal,
      marginPct: Number.isFinite(margin) ? margin : 15,
      lineItems: [
        ...lines.map(line => ({
          description: line.description,
          qty: line.qty,
          unitPrice: (line.materialUnit ?? line.unitPrice) + (line.labourUnit ?? 0),
          materialUnit: line.materialUnit ?? line.unitPrice,
          labourUnit: line.labourUnit ?? 0,
        })),
        ...(originalRef ? [revisionLine(originalRef)] : []),
      ],
      approvalStatus: "ready_for_approval",
      scanId: job.takeoffScanId,
    });
    setBusy(false);
    if (result.ok === false) {
      setUploadError(result.error);
      return;
    }
    if (job.takeoffScanId) {
      navigate(`/detection/${job.takeoffScanId}?estimate=${encodeURIComponent(result.reference)}`);
    }
  }

  function draftVariationInvoice(job: VariationJob) {
    if (job.money.variationExGst == null) {
      setUploadError("Save both quotes before drafting the invoice. There is no contract variation to use.");
      return;
    }
    const amountExGst = Math.abs(job.money.variationExGst);
    const invoice = draftInvoice({
      source: "variation",
      sourceRef: job.quoteReference || latest?.scan.file_name || "variation",
      jobName: job.title,
      clientName: job.versions[0]?.scan.client || "",
      description: job.money.variationExGst < 0 ? `${job.title} variation credit` : `${job.title} variation`,
      amountExGst,
    });
    downloadCsvFile("variation-xero.csv", toXeroCsv([invoice]));
    downloadCsvFile("variation-myob.csv", toMyobCsv([invoice]));
    fetch("/api/beta/records?kind=invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "variation",
        source_ref: invoice.sourceRef,
        job_name: invoice.jobName,
        client_name: invoice.clientName,
        amount: invoice.amount,
        tax: invoice.tax,
        status: "draft",
        lines: invoice.lines,
      }),
    }).catch(() => undefined);
  }

  function runAction(job: VariationJob, action: VariationAction) {
    if (action.id === "upload_revised_plan") {
      fileRef.current?.click();
      return;
    }
    if (action.id === "open_takeoff" && job.takeoffScanId) {
      navigate(`/detection/${job.takeoffScanId}`);
      return;
    }
    if (action.id === "submit_for_approval" || action.id === "open_approvals") {
      navigate(approvalsHref(job.takeoffScanId, job.quoteReference));
      return;
    }
    if (action.id === "create_new_estimate") {
      void createNewEstimate(job);
      return;
    }
    if (action.id === "draft_invoice") draftVariationInvoice(job);
    if (action.id === "export_pdf") window.print();
    if (action.id === "export_csv" && latest) downloadCsvFile("variation.csv", variationCsv(latest.changes));
  }

  const loading = scansQuery.loading || estimatesQuery.loading;
  const scansFailed = scansQuery.error;

  return (
    <div className="variation-flow es-flow">
      <input
        ref={fileRef}
        type="file"
        aria-label="Revised plan"
        accept=".pdf,.png,application/pdf,image/png"
        style={{ display: "none" }}
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) void onRevisedPlan(file);
          event.target.value = "";
        }}
      />
      <PageHeader
        crumb="Projects"
        title="Variations"
        sub="Each variation shows the step it is on, who it is waiting on, and how the contract changes."
      />

      {loading && jobs.length === 0 && (
        <p role="status" style={{ color: C.text }}>Loading variations…</p>
      )}

      {scansFailed && (
        <div className="variation-note" role="alert">
          <strong style={{ display: "block", marginBottom: 4 }}>Variations didn’t load</strong>
          <p style={{ margin: "0 0 12px" }}>{scansQuery.errorMessage || "Check the connection and try again."}</p>
          <PrimaryButton onClick={scansQuery.reload}>Try again</PrimaryButton>
        </div>
      )}

      {!scansFailed && estimatesQuery.error && (
        <div className="variation-note" role="alert">
          <strong style={{ display: "block", marginBottom: 4 }}>Quotes didn’t load</strong>
          <p style={{ margin: "0 0 12px" }}>The contract and the approval step may be incomplete.</p>
          <GhostButton onClick={estimatesQuery.reload}>Try again</GhostButton>
        </div>
      )}

      {!loading && !scansFailed && jobs.length === 0 && (
        <EmptyState
          title="No takeoff to compare"
          body="Upload a plan and review the detected items. Then come back and upload the revised drawing."
          ctaLabel="Upload plan"
          onCta={() => navigate("/detection/new")}
        />
      )}

      {jobs.length > 0 && (
        <>
          <ul className="variation-jobs" aria-label="Variations">
            {jobs.map(job => {
              const stepNumber = job.flow.allComplete ? 6 : job.flow.currentIndex + 1;
              return (
                <li key={job.key}>
                  <button
                    type="button"
                    className="variation-job"
                    aria-pressed={job.key === selected?.key}
                    onClick={() => selectJob(job.key)}
                  >
                    <span className="variation-job-top">
                      <span style={{ fontWeight: 700 }}>{job.title}</span>
                      <StatusChip label={job.flow.chip} />
                    </span>
                    <span style={{ color: "#334155", fontSize: 14 }}>
                      Step {stepNumber} of 6 · {job.flow.stepLabel}
                    </span>
                    <span style={{ color: C.text, fontSize: 14 }}>{job.flow.headline}</span>
                    {job.money.variationIncGst != null && (
                      <span style={{ fontFamily: FONT.mono, fontWeight: 700 }}>{signedInc(job.money.variationIncGst)}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          {selected && (
            <VariationDetail
              job={selected}
              busy={busy}
              uploadError={uploadError}
              notes={notes}
              noteFor={noteFor}
              onNoteFor={setNoteFor}
              onNotes={setNotes}
              onAction={action => runAction(selected, action)}
            />
          )}
        </>
      )}
      <Footer />
    </div>
  );
}

function VariationDetail({
  job,
  busy,
  uploadError,
  notes,
  noteFor,
  onNoteFor,
  onNotes,
  onAction,
}: {
  job: VariationJob;
  busy: boolean;
  uploadError: string | null;
  notes: Record<string, string>;
  noteFor: string | null;
  onNoteFor: (value: string | null) => void;
  onNotes: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onAction: (action: VariationAction) => void;
}) {
  const latest = job.versions.length > 1 ? job.versions[job.versions.length - 1] : null;
  const primary = job.flow.primary;
  const primaryLabel = busy && primary?.id === "upload_revised_plan"
    ? "Reading revised plan…"
    : busy && primary?.id === "create_new_estimate"
      ? "Creating estimate…"
      : primary?.label;
  const first = job.versions[0];
  const variance = first && latest && job.baseEstimate
    ? estimateVariance({
      originalRef: job.baseEstimate.reference || job.baseEstimate.ref || null,
      originalLines: first.lines,
      nextLines: latest.lines,
      originalEstimate: job.baseEstimate,
      nextEstimate: job.revisedEstimate,
    })
    : null;
  const flagged = latest
    ? latest.changes.filter(line => Math.abs(line.materialDelta + line.labourDelta) >= 200 || line.change === "removed").slice(0, 6)
    : [];

  return (
    <div>
      <VariationBanner flow={job.flow} primaryLabel={primaryLabel} busy={busy} onAction={onAction} />
      {uploadError && <p className="variation-note" role="alert">{uploadError}</p>}
      {job.quoteReference && (
        <p style={{ margin: "0 0 12px", color: "#334155" }}>
          {job.revisedEstimate ? "Quote" : "Original quote"} {job.quoteReference}
        </p>
      )}
      <ContractFigures job={job} />
      {variance && <EstimateVariancePanel variance={variance} mode="summary" />}
      {job.flow.secondary.length > 0 && (
        <div className="variation-actions" role="group" aria-label="Other actions">
          {job.flow.secondary.map(action => (
            <GhostButton key={action.id} onClick={() => onAction(action)}>{action.label}</GhostButton>
          ))}
        </div>
      )}

      {latest && latest.changes.length > 0 && (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            {[
              ["Added", latest.changes.filter(line => line.change === "added").length],
              ["Removed", latest.changes.filter(line => line.change === "removed").length],
              ["Changed", latest.changes.filter(line => line.change === "increased" || line.change === "decreased").length],
            ].filter(([, count]) => count > 0).map(([label, count]) => (
              <Count key={label} label={String(label)} count={Number(count)} />
            ))}
          </div>
          <p style={{ color: "#334155", fontSize: 14, marginTop: 0 }}>
            Line changes are ex GST. The contract above includes margin and GST.
          </p>
          <Card style={{ padding: 0, marginBottom: 16, overflow: "auto" }}>
            <table className="es-data-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr>
                  {["Change", "Component", "Was", "Now", "Cost impact"].map(heading => (
                    <th key={heading} style={{ textAlign: "left", padding: 10, background: "#F8FAFC", color: "#334155", fontSize: 12 }}>{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {latest.changes.map(line => (
                  <tr key={`${line.change}-${line.description}`}>
                    <td data-label="Change" style={{ padding: 10, borderTop: `1px solid ${C.border}` }}>{TONE[line.change].label}</td>
                    <td data-label="Component" style={{ padding: 10, borderTop: `1px solid ${C.border}` }}>{line.description}</td>
                    <td data-label="Was" style={{ padding: 10, borderTop: `1px solid ${C.border}` }}>{line.prevQty || "—"}</td>
                    <td data-label="Now" style={{ padding: 10, borderTop: `1px solid ${C.border}` }}>{line.newQty || "—"}</td>
                    <td data-label="Cost impact" style={{ padding: 10, borderTop: `1px solid ${C.border}`, fontWeight: 700 }}>{signedEx(line.delta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      {flagged.length > 0 && (
        <>
          <h3 style={{ fontSize: 14, margin: "0 0 8px" }}>Lines to check</h3>
          <p style={{ color: "#334155", fontSize: 14, marginTop: 0 }}>These lines moved by $200 or more, or were removed.</p>
          {flagged.map(line => (
            <Card key={`risk-${line.description}`} style={{ padding: 12, marginBottom: 8 }}>
              <div style={{ fontWeight: 700 }}>{TONE[line.change].label}: {line.description}</div>
              <div style={{ color: "#334155", fontSize: 14, marginTop: 4 }}>{signedEx(line.materialDelta + line.labourDelta)}</div>
              {notes[line.description] && <div style={{ marginTop: 4 }}>{notes[line.description]}</div>}
              {noteFor === line.description ? (
                <input
                  aria-label={`Note for ${line.description}`}
                  value={notes[line.description] || ""}
                  onChange={event => onNotes(current => ({ ...current, [line.description]: event.target.value }))}
                  onBlur={() => onNoteFor(null)}
                  style={{ marginTop: 8, minHeight: 44, width: "100%", maxWidth: 420, fontSize: 16, borderRadius: 8, border: `1px solid ${C.border}`, padding: "0 8px", background: "#fff" }}
                />
              ) : (
                <div style={{ marginTop: 8 }}>
                  <GhostButton onClick={() => onNoteFor(line.description)}>Add note</GhostButton>
                </div>
              )}
            </Card>
          ))}
        </>
      )}

      <p style={{ color: "#334155", fontSize: 14 }}>
        Materials stay at the saved takeoff price. Labour is the matching rate-library allowance and is stored on the revised scan so it is still here after a refresh.
      </p>

      {job.versions.map((version, index) => (
        <Card key={version.scan.id || `variation-${index}`} style={{ padding: "16px 18px", marginBottom: 12 }}>
          <div style={{ fontWeight: 700 }}>{index === 0 ? "Original plan" : `Variation ${index}`}</div>
          <div style={{ color: "#334155", fontSize: 14, marginTop: 4 }}>
            {version.scan.file_name || "Plan"}
            {" · "}
            {formatGstMoney(version.materials, "ex")} materials
            {" · "}
            {formatGstMoney(version.labour, "ex")} labour
          </div>
          <p style={{ margin: "8px 0 0", color: "#334155" }}>
            {index === 0
              ? `${version.lines.length} original items are ready.`
              : version.changes.length === 0
                ? "This plan matches the previous takeoff."
                : `${version.changes.length} line changes are in the table above.`}
          </p>
        </Card>
      ))}
    </div>
  );
}

function VariationBanner({
  flow,
  primaryLabel,
  busy,
  onAction,
}: {
  flow: VariationFlow;
  primaryLabel?: string;
  busy: boolean;
  onAction: (action: VariationAction) => void;
}) {
  const tone = flow.phase === "superseded" ? "replaced" : flow.allComplete ? "done" : "open";
  const stepNumber = flow.allComplete ? 6 : flow.currentIndex + 1;
  const states = variationStepStates(flow);
  return (
    <>
      <section className={`variation-banner variation-banner-${tone}`} aria-labelledby="variation-status-heading">
        <div className="variation-banner-copy">
          <p className="variation-kicker">
            {flow.phase === "superseded" ? "Replaced" : `Step ${stepNumber} of 6 · ${flow.stepLabel}`}
          </p>
          <h2 id="variation-status-heading">{flow.headline}</h2>
          <p>{flow.detail}</p>
        </div>
        {flow.primary && primaryLabel && (
          <PrimaryButton
            disabled={busy && (flow.primary.id === "upload_revised_plan" || flow.primary.id === "create_new_estimate")}
            ariaBusy={busy && (flow.primary.id === "upload_revised_plan" || flow.primary.id === "create_new_estimate")}
            onClick={() => onAction(flow.primary as VariationAction)}
          >
            {primaryLabel}
          </PrimaryButton>
        )}
      </section>
      <div style={{ background: "#fff", border: `1px solid ${C.border}`, borderRadius: 12, padding: "14px 14px 10px", marginBottom: 16 }}>
        <ol className="variation-steps" aria-label="Variation steps">
          {VARIATION_STEPS.map((step, index) => (
            <Step key={step} index={index} label={step} state={states[index]} />
          ))}
        </ol>
      </div>
    </>
  );
}

function Step({ index, label, state }: { index: number; label: string; state: VariationStepVisual }) {
  const stateText = state === "done" ? "Done" : state === "current" ? "Current step" : "Upcoming";
  return (
    <li className="variation-step" data-state={state} aria-current={state === "current" ? "step" : undefined}>
      <span className="variation-step-mark" aria-hidden="true">{state === "done" ? "✓" : index + 1}</span>
      <span className="variation-step-label">
        {label}
        <span className="sr-only">, {stateText}</span>
      </span>
    </li>
  );
}

function ContractFigures({ job }: { job: VariationJob }) {
  const { original, variationIncGst, next, caption } = job.money;
  return (
    <div>
      <dl className="variation-money">
        <div>
          <dt>Original contract</dt>
          <dd>{original ? formatGstMoney(original.incGst, "inc") : "Not priced yet"}</dd>
        </div>
        <div>
          <dt>This variation</dt>
          <dd>{variationIncGst == null ? "Not priced yet" : signedInc(variationIncGst)}</dd>
        </div>
        <div>
          <dt>New total</dt>
          <dd>{next ? formatGstMoney(next.incGst, "inc") : "Not priced yet"}</dd>
        </div>
      </dl>
      <p style={{ color: "#334155", fontSize: 13, marginTop: 0 }}>{caption}</p>
    </div>
  );
}

function StatusChip({ label }: { label: string }) {
  const tone = CHIP[label] || { fg: "#1e293b", bg: "#f1f5f9" };
  return <span className="variation-chip" style={{ color: tone.fg, background: tone.bg }}>{label}</span>;
}

function Count({ label, count }: { label: string; count: number }) {
  return (
    <span className="variation-chip" style={{ color: "#1e293b", background: "#f1f5f9" }}>
      {count} {label.toLowerCase()}
    </span>
  );
}

function variationCsv(lines: VariationLine[]): string {
  const rows = [["Change", "Component", "Was", "Now", "Cost impact"], ...lines.map(line => [line.change, line.description, String(line.prevQty), String(line.newQty), String(line.materialDelta + line.labourDelta)])];
  return rows.map(row => row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");
}

function downloadCsvFile(name: string, contents: string) {
  const blob = new Blob([contents], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

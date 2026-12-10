import React, { useEffect, useMemo, useState } from "react";
import { FileDown, Send } from "lucide-react";
import { C, FONT, RADIUS } from "./tokens";
import { Card } from "../ui/anthropic";
import { GhostButton, PrimaryButton } from "../ui/anthropic/Button";
import { fetchRateLibrary, type RateRow } from "../../services/supabaseData";
import { persistQuoteFromScan, setEstimateApproval } from "../../services/persistQuote";
import { type ApprovalStatus } from "../../lib/approvalStatus";
import { quoteStatusFromRecord } from "../../lib/quoteStatus";
import { downloadEstimatePDF, estimatePdfBase64 } from "../../utils/estimatePdf";
import { getActiveCompanyProfile } from "../../services/companyProfile";
import { computeQuoteTotals, roundCents } from "../../lib/quoteTotals";
import { formatMoney } from "../../lib/money";
import { savedContract } from "../../lib/savedContract";
import { clampMargin } from "../../lib/margin";
import {
  GROUP_LABEL,
  billableItems,
  formatVerified,
  groupForItem,
  verifiedPercent,
  type RateLike,
} from "../../lib/takeoff";
import { loadAssemblies, loadLabourRate } from "../../lib/assemblies";
import { labourNote, loadLabourCard, sumLabourByRole, type LabourLine } from "../../lib/labourRates";
import { priceItem } from "../../lib/quoteSource";
import { loadPriceList } from "../../lib/contractorPrices";
import { generateScope, scopeLineItem, type ScopeOfWorks } from "../../lib/scopeOfWorks";
import ScopeOfWorksCard, { ScopePreview } from "./ScopeOfWorksCard";
import { recallPlanContext } from "../../lib/planContext";
import { groupEstimateLines } from "../../lib/groupEstimateLines";
import { newSupplierToken, supplierPath, SUPPLIERS } from "../../lib/supplierLink";
import type { StoredDetectedItem } from "../../lib/scanRecord";
import {
  DEFAULT_SUPPLIER_NAME,
  materialsCsv,
  materialsMailto,
  type MaterialLine,
  type MaterialStatus,
} from "../../lib/materialsRequest";
import { downloadMaterialsPdf } from "../../utils/materialsPdf";
import { fetchWorkspaceSettings } from "../../services/workspaceSettings";
import { supabase } from "../../services/supabaseClient";
import { ensureMaterialsRequest } from "../../services/materialsRequest";

interface Props {
  items: StoredDetectedItem[];
  reference?: string | null;
  jobName: string;
  siteAddress: string;
  clientName?: string;
  drawingFile?: string;
  scanId?: string;
  marginPct: number;
  minVerifiedPct: number | null;
  approvalStatus?: ApprovalStatus | null;
  /** Saved quote figures. An approved quote displays this contract, not the live lines. */
  contractQuote?: {
    subtotal?: number | null;
    marginPct?: number | null;
    value?: number | null;
  } | null;
  initialScope?: ScopeOfWorks | null;
  onBack: () => void;
  onSaved: (reference: string) => void;
  onApproval?: (status: ApprovalStatus) => void;
}

interface OrderLine {
  description: string;
  category: string;
  qty: number;
  materialUnit: number;
  labourUnit: number;
  labourNote?: string;
}

function orderLines(items: StoredDetectedItem[], rates: RateLike[]): { lines: OrderLine[]; usingDetected: boolean } {
  const confirmed = items.filter(item => (item.status === "confirmed" || item.status === "added") && item.qty > 0);
  const source = confirmed.length > 0 ? confirmed : billableItems(items);
  return {
    usingDetected: confirmed.length === 0 && source.length > 0,
    lines: groupEstimateLines(source.map(item => {
      const quote = priceItem(item, rates, loadAssemblies(), loadLabourRate(), loadPriceList(), loadLabourCard());
      return {
        description: item.desc || "Item",
        category: item.category || GROUP_LABEL[groupForItem(item)],
        qty: item.qty,
        unitPrice: quote.sellUnit,
        code: item.rateCode,
        materialUnit: quote.materialUnit,
        labourUnit: quote.labourUnit,
        labourNote: quote.labourLines.length ? labourNote(quote.labourLines) : undefined,
        ids: [item.id],
      };
    })).map(line => ({
      description: line.description,
      category: line.category || "",
      qty: line.qty,
      materialUnit: line.materialUnit,
      labourUnit: line.labourUnit,
      labourNote: line.labourNote,
    })),
  };
}

function labourByRoleFor(items: StoredDetectedItem[], rates: RateLike[]): LabourLine[] {
  const card = loadLabourCard();
  if (!card) return [];
  const confirmed = items.filter(item => (item.status === "confirmed" || item.status === "added") && item.qty > 0);
  const source = confirmed.length > 0 ? confirmed : billableItems(items);
  const rows: LabourLine[] = [];
  for (const item of source) {
    const quote = priceItem(item, rates, loadAssemblies(), loadLabourRate(), loadPriceList(), card);
    for (const line of quote.labourLines) {
      rows.push({ ...line, hours: line.hours * item.qty, amount: Math.round(line.amount * item.qty * 100) / 100 });
    }
  }
  return sumLabourByRole(rows);
}

export default function SignOrderStep({
  items,
  reference,
  jobName,
  siteAddress,
  clientName,
  drawingFile,
  scanId,
  marginPct,
  minVerifiedPct,
  approvalStatus,
  contractQuote = null,
  initialScope = null,
  onBack,
  onSaved,
  onApproval,
}: Props) {
  const company = getActiveCompanyProfile();
  const [rates, setRates] = useState<RateRow[]>([]);
  const [quoteRef, setQuoteRef] = useState(reference || "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [docusignReady, setDocusignReady] = useState(false);
  const [docusignMissing, setDocusignMissing] = useState<string[]>(["DOCUSIGN_PRIVATE_KEY"]);
  const [signerName, setSignerName] = useState("");
  const [signerEmail, setSignerEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [envelopeId, setEnvelopeId] = useState<string | null>(null);
  const [approval, setApproval] = useState<ApprovalStatus>(approvalStatus || "ready_for_approval");
  const quoteStatus = quoteStatusFromRecord({ approval_status: approval });
  const [signError, setSignError] = useState<string | null>(null);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [supplierEmail, setSupplierEmail] = useState("");
  const [materialLines, setMaterialLines] = useState<MaterialLine[]>([]);
  const [materialStatus, setMaterialStatus] = useState<MaterialStatus>("draft");
  const [quoteMargin, setQuoteMargin] = useState(() => clampMargin(marginPct));
  const [supplierName, setSupplierName] = useState<string>(DEFAULT_SUPPLIER_NAME);
  const [supplierLink, setSupplierLink] = useState<string | null>(null);
  const [supplierNote, setSupplierNote] = useState<string | null>(null);

  useEffect(() => {
    setQuoteRef(reference || "");
  }, [reference]);

  useEffect(() => {
    if (approvalStatus) setApproval(approvalStatus);
  }, [approvalStatus]);

  useEffect(() => {
    setQuoteMargin(clampMargin(marginPct));
  }, [marginPct]);

  useEffect(() => {
    let cancelled = false;
    fetchRateLibrary().then(result => {
      if (!cancelled && Array.isArray(result?.data)) setRates(result.data as RateRow[]);
    }).catch(() => undefined);
    fetch("/api/integrations/status").then(res => res.json()).then(json => {
      if (cancelled || !json?.docusign) return;
      setDocusignReady(Boolean(json.docusign.configured));
      setDocusignMissing(json.docusign.missing || []);
    }).catch(() => undefined);
    fetchWorkspaceSettings().then(settings => {
      if (!cancelled) setSupplierEmail(settings.supplierEmail || "");
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const priced = useMemo(() => orderLines(items, rates), [items, rates]);
  const scopeKey = items.map(item => `${item.id}|${item.desc}|${item.qty}|${item.room || ""}|${item.conf}|${item.unitPrice ?? ""}|${item.status || ""}`).join(";");
  const generatedScope = useMemo(() => {
    const plan = recallPlanContext(drawingFile);
    return generateScope({
      items,
      assemblies: loadAssemblies(),
      legend: plan?.legend,
      schedules: plan?.schedules,
    });
  }, [scopeKey, drawingFile]);
  const [scope, setScope] = useState<ScopeOfWorks>(initialScope || generatedScope);
  const [scopeEdited, setScopeEdited] = useState(Boolean(initialScope));
  const savedScopeKey = initialScope ? JSON.stringify(initialScope) : "";
  useEffect(() => {
    if (!savedScopeKey || scopeEdited) return;
    setScope(initialScope as ScopeOfWorks);
    setScopeEdited(true);
  }, [savedScopeKey, scopeEdited, initialScope]);
  useEffect(() => {
    if (scopeEdited || savedScopeKey) return;
    setScope(generatedScope);
  }, [generatedScope, scopeEdited, savedScopeKey]);
  const groups = useMemo(() => {
    const map = new Map<string, OrderLine[]>();
    for (const line of priced.lines) {
      const list = map.get(line.category) ?? [];
      list.push(line);
      map.set(line.category, list);
    }
    return [...map.entries()].map(([category, lines]) => ({
      category,
      lines,
      materials: lines.reduce((sum, line) => sum + line.qty * line.materialUnit, 0),
      labour: lines.reduce((sum, line) => sum + line.qty * line.labourUnit, 0),
    }));
  }, [priced.lines]);

  const materialsSub = groups.reduce((sum, group) => sum + group.materials, 0);
  const labourSub = groups.reduce((sum, group) => sum + group.labour, 0);
  const subtotal = materialsSub + labourSub;
  const marginLocked = Boolean(quoteRef) || approval === "sent_for_signature" || approval === "approved" || approval === "materials_sent";
  const totals = computeQuoteTotals(subtotal, quoteMargin);
  const signed = approval === "approved" || approval === "materials_sent";
  const frozen = savedContract({
    items,
    subtotal: contractQuote?.subtotal,
    marginPct: contractQuote?.marginPct ?? quoteMargin,
    value: contractQuote?.value,
    locked: signed,
  });
  const useFrozen = signed && frozen.incGst > 0;
  const shownEx = useFrozen ? frozen.exGst : roundCents(totals.subtotal + totals.marginAmount);
  const shownGst = useFrozen ? roundCents(frozen.incGst - frozen.exGst) : totals.gst;
  const shownTotal = useFrozen ? frozen.incGst : totals.total;
  const linesMoved = useFrozen && roundCents(totals.total) !== roundCents(frozen.incGst);
  const fixedNote = linesMoved
    ? `Approved contract is fixed at ${formatMoney(frozen.exGst, { gst: "ex" })}. Takeoff lines have changed since approval.`
    : null;
  const verified = verifiedPercent(items);
  const verifiedLabel = formatVerified(items);
  const belowMinimum = minVerifiedPct != null && verified < minVerifiedPct;

  useEffect(() => {
    setMaterialLines(priced.lines.map(line => ({
      product: line.description,
      qty: line.qty,
      brand: "",
      unit: "ea",
      notes: "",
    })));
  }, [priced.lines]);

  const materialUnitAt = (index: number) => priced.lines[index]?.materialUnit ?? 0;

  async function saveQuote() {
    if (priced.lines.length === 0) {
      setSaveError("There are no lines to save.");
      return;
    }
    if (belowMinimum) {
      setSaveError(`This workspace requires ${minVerifiedPct}% verified before a quote can be saved.`);
      return;
    }
    setSaving(true);
    setSaveError(null);
    const result = await persistQuoteFromScan({
      client: clientName || "",
      projectName: jobName,
      drawingFile: drawingFile ?? null,
      subtotal: totals.subtotal,
      marginPct: quoteMargin,
      lineItems: [
        ...priced.lines.map(line => ({
          description: line.description,
          category: line.category,
          qty: line.qty,
          unitPrice: line.materialUnit + line.labourUnit,
          materialUnit: line.materialUnit,
          labourUnit: line.labourUnit,
        })),
        { description: "Takeoff verified", qty: 0, unitPrice: 0, meta: "takeoff", verifiedPct: verified },
        scopeLineItem(scope),
      ],
      scopeOfWorks: scope,
      approvalStatus: "ready_for_approval",
      scanId,
      verifiedPct: verified,
    });
    setSaving(false);
    if (result.ok === false) {
      setSaveError(result.error);
      return;
    }
    setQuoteRef(result.reference);
    setApproval("ready_for_approval");
    onApproval?.("ready_for_approval");
    onSaved(result.reference);
  }

  async function persistApproval(next: ApprovalStatus) {
    if (!quoteRef) {
      setSignError("Save the quote before changing its approval status.");
      return false;
    }
    const result = await setEstimateApproval(quoteRef, next);
    if (result.ok === false) {
      setSignError(result.error);
      return false;
    }
    setApproval(next);
    onApproval?.(next);
    if (next === "approved") {
      const created = await ensureMaterialsRequest({
        estimateRef: quoteRef,
        scanId,
        jobName,
        lines: materialLines,
      });
      if (created.ok === false) setSignError(created.error);
      else if (created.created) setSignError(null);
    }
    return true;
  }

  async function downloadQuote() {
    setPdfBusy(true);
    try {
      await downloadEstimatePDF(quotePdfInput());
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not generate the PDF.");
    } finally {
      setPdfBusy(false);
    }
  }

  function quotePdfInput() {
    return {
      company,
      estimateNumber: quoteRef || "EST-DRAFT",
      date: new Date().toLocaleDateString("en-AU"),
      drawingFile,
      projectName: jobName || "Electrical estimate",
      clientName,
      items: priced.lines.map(line => ({
        description: line.description,
        category: line.category,
        qty: line.qty,
        unitPrice: line.materialUnit + line.labourUnit,
      })),
      marginPercent: quoteMargin,
      scope,
      labourByRole: labourByRoleFor(items, rates),
      contractIncGst: useFrozen ? frozen.incGst : undefined,
    };
  }

  async function sendForSignature() {
    if (!quoteRef) {
      setSignError("Save the quote first, then send it for signature.");
      return;
    }
    if (!signerName.trim() || !signerEmail.trim()) {
      setSignError("Signer name and email are required.");
      return;
    }
    setSending(true);
    setSignError(null);
    if (!docusignReady) {
      const marked = await persistApproval("sent_for_signature");
      setSending(false);
      if (marked) setSignError("Marked as sent for signature. DocuSign stays off until DOCUSIGN_PRIVATE_KEY is set.");
      return;
    }
    try {
      const documentBase64 = await estimatePdfBase64(quotePdfInput());
      const res = await fetch("/api/docusign/envelope", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          signerEmail: signerEmail.trim(),
          signerName: signerName.trim(),
          estimateRef: quoteRef,
          projectName: jobName,
          estimateValue: shownInc,
          documentBase64,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "DocuSign did not send the envelope.");
      const marked = await persistApproval("sent_for_signature");
      if (!marked) return;
      setEnvelopeId(json.envelopeId || "sent");
      void supabase.from("approval_audit").insert({
        envelope_id: json.envelopeId,
        estimate_ref: quoteRef,
        signer_email: signerEmail.trim(),
        action: "envelope_sent",
        actor: "system",
      });
    } catch (err) {
      setSignError(err instanceof Error ? err.message : "Could not send for signature.");
    } finally {
      setSending(false);
    }
  }

  const mailto = materialsMailto({
    jobName,
    siteAddress,
    requiredBy: "",
    supplierName: DEFAULT_SUPPLIER_NAME,
    supplierEmail,
    notes: "Estimated from our rate library. Please price on our trade terms.",
    lines: materialLines,
    status: materialStatus,
  });

  return (
    <div className="es-split">
      <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
        <Card style={{ padding: 22 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0, fontFamily: FONT.heading, fontSize: 20 }}>Quote breakdown</h2>
            <strong style={{ color: C.orange, opacity: 1 }}>{verifiedLabel}</strong>
          </div>
          {priced.usingDetected && (
            <p style={{ color: C.amber, fontSize: 14 }}>No lines are confirmed yet. Showing the detected counts. Confirm them on review when you can.</p>
          )}
          {groups.map(group => (
            <section key={group.category} style={{ marginTop: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
                <span>{group.category}</span>
                <span style={{ fontFamily: FONT.mono }}>{formatMoney(group.materials + group.labour, { gst: "ex" })}</span>
              </div>
              {group.lines.map(line => (
                <div key={`${line.description}-${line.materialUnit}-${line.labourUnit}`} className="es-sign-line" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.4fr) repeat(3, minmax(72px, auto))", gap: 8, padding: "10px 0", borderTop: `1px solid ${C.border}`, fontSize: 14 }}>
                  <span>{line.description}{line.labourNote ? <span style={{ display: "block", color: C.textMuted, fontSize: 12 }}>{line.labourNote}</span> : null}</span>
                  <span style={{ fontFamily: FONT.mono }}>{line.qty}</span>
                  <span style={{ fontFamily: FONT.mono }}>Labour {formatMoney(line.qty * line.labourUnit, { gst: "ex" })}</span>
                  <span style={{ fontFamily: FONT.mono }}>Materials {formatMoney(line.qty * line.materialUnit, { gst: "ex" })}</span>
                </div>
              ))}
            </section>
          ))}
          {groups.length === 0 && <p style={{ color: C.textMuted }}>This scan has no priced lines yet.</p>}
          <ScopePreview scope={scope} />
          <div style={{ marginTop: 16, borderTop: `2px solid ${C.text}`, paddingTop: 10 }}>
            {!useFrozen && (
              <>
                <Money label="Materials" value={materialsSub} />
                <Money label="Labour" value={labourSub} />
                <Money label={`Margin (${totals.marginPct}%)`} value={totals.marginAmount} />
              </>
            )}
            <Money label="Subtotal ex GST" value={shownEx} />
            <label style={{ display: "block", marginTop: 8, fontSize: 13, color: C.textMuted }}>
              Quote margin %
              <input
                aria-label="Quote margin percent"
                inputMode="decimal"
                value={quoteMargin}
                disabled={marginLocked}
                onChange={event => setQuoteMargin(clampMargin(event.target.value, quoteMargin))}
                style={{ ...inputStyle, width: "100%", marginTop: 4 }}
              />
            </label>
            {marginLocked && (
              <p style={{ margin: "6px 0 0", fontSize: 13, color: C.textMuted }}>
                This quote keeps the {totals.marginPct}% margin it was saved with.
              </p>
            )}
            <Money label={`GST (${useFrozen ? 10 : totals.gstRatePct}%)`} value={shownGst} plain />
            <Money label="Total inc GST" value={shownTotal} basis="inc" strong />
            {fixedNote && <p style={{ margin: "8px 0 0", fontSize: 13, color: C.text }}>{fixedNote}</p>}
          </div>
        </Card>

        <Card style={{ padding: 22 }}>
          <ScopeOfWorksCard
            scope={scope}
            onChange={next => { setScopeEdited(true); setScope(next); }}
            onRebuild={() => { setScopeEdited(false); setScope(generatedScope); }}
          />
        </Card>

        <Card style={{ padding: 22 }}>
          <h2 style={{ margin: "0 0 8px", fontFamily: FONT.heading, fontSize: 18 }}>Materials</h2>
          <p style={{ margin: "0 0 12px", color: C.textMuted, fontSize: 14 }}>
            Products and quantities only. The quote price is the assembly sell, or the rate code when the line has one. Nothing is emailed until you send it. The supplier link prices this request only.
          </p>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Estimated materials {formatMoney(materialLines.reduce((sum, line, index) => sum + line.qty * materialUnitAt(index), 0), { gst: "ex" })}</div>
          {materialLines.map((line, index) => (
            <div key={`${line.product}-${index}`} className="es-sign-line" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.2fr) 88px minmax(100px, 1fr) minmax(100px, 1fr)", gap: 8, padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
              <span>
                {line.product}
                <span style={{ display: "block", color: C.textMuted, fontSize: 12 }}>{formatMoney(materialUnitAt(index) * line.qty, { gst: "ex" })}</span>
              </span>
              <input aria-label={`Quantity for ${line.product}`} inputMode="numeric" value={line.qty} onChange={event => updateMaterial(index, { qty: Number(event.target.value) || 0 })} style={inputStyle} />
              <input aria-label={`Brand for ${line.product}`} value={line.brand} placeholder="Brand" onChange={event => updateMaterial(index, { brand: event.target.value })} style={inputStyle} />
              <input aria-label={`Notes for ${line.product}`} value={line.notes} placeholder="Notes" onChange={event => updateMaterial(index, { notes: event.target.value })} style={inputStyle} />
            </div>
          ))}
          <label style={{ display: "block", marginTop: 12, fontSize: 13, color: C.textMuted }}>
            Supplier
            <select aria-label="Supplier" value={supplierName} onChange={event => setSupplierName(event.target.value)} style={{ ...inputStyle, width: "100%", marginTop: 4 }}>
              {SUPPLIERS.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label style={{ display: "block", marginTop: 12, fontSize: 13, color: C.textMuted }}>
            Supplier email
            <input aria-label="Supplier email" type="email" value={supplierEmail} placeholder="orders@example.com.au" onChange={event => setSupplierEmail(event.target.value)} style={{ ...inputStyle, width: "100%", marginTop: 4 }} />
          </label>
          <p style={{ fontSize: 13, color: C.textMuted }}>Approval: {quoteStatus.label}. {quoteStatus.copy} Materials request: {materialStatus}. Signature: {envelopeId ? `sent ${envelopeId}` : approval === "sent_for_signature" || approval === "approved" || approval === "materials_sent" ? quoteStatus.label : "not sent"}.</p>
          {materialsOpen && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <GhostButton onClick={() => downloadMaterialsPdf({
                jobName, siteAddress, requiredBy: "", supplierName: DEFAULT_SUPPLIER_NAME, supplierEmail, notes: "", lines: materialLines, status: materialStatus,
              })}>Export PDF</GhostButton>
              <GhostButton onClick={() => downloadCsv(materialLines, jobName, siteAddress)}>Export CSV</GhostButton>
              {mailto ? (
                <a href={mailto} style={linkButton}>Open email draft</a>
              ) : (
                <span style={{ color: C.amber, fontSize: 14 }}>Add the supplier email, then open the draft yourself.</span>
              )}
              {quoteRef && (
                <GhostButton onClick={async () => {
                  const ok = await persistApproval("materials_sent");
                  if (ok) setMaterialStatus("sent");
                }}>Mark materials sent</GhostButton>
              )}
              <GhostButton onClick={() => void createSupplierLink()}>Create supplier link</GhostButton>
              {supplierLink && <a href={supplierLink} style={linkButton}>Open supplier link</a>}
              {supplierNote && <span style={{ color: C.textMuted, fontSize: 13 }}>{supplierNote}</span>}
            </div>
          )}
        </Card>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Card style={{ padding: 18, color: C.text }}>
          <div style={{ fontSize: 13, color: C.text }}>Subtotal ex GST</div>
          <div style={{ fontFamily: FONT.heading, fontSize: 32, fontWeight: 800, color: C.text, opacity: 1 }}>{formatMoney(shownEx, { gst: "ex" })}</div>
          {fixedNote && <p style={{ margin: "8px 0 0", fontSize: 13, color: C.text }}>{fixedNote}</p>}
          <div style={{ color: C.orange, fontWeight: 700, marginTop: 6, opacity: 1 }}>{verifiedLabel}</div>
          <div style={{ marginTop: 8, fontSize: 14, color: C.text }}>Quote {quoteRef || "not saved yet"}</div>
          {signed ? (
            <div style={{ marginTop: 8 }}>
              <span style={{ display: "inline-block", background: C.greenSoft, color: "#065F46", fontWeight: 700, fontSize: 13, borderRadius: 999, padding: "4px 10px" }}>{quoteStatus.label}</span>
              <div style={{ marginTop: 6, fontSize: 14, color: C.text }}>{quoteStatus.copy}</div>
            </div>
          ) : (
            <>
              <div style={{ marginTop: 6, fontWeight: 600, color: C.text }}>{quoteStatus.label}</div>
              <div style={{ marginTop: 4, fontSize: 13, color: C.text }}>{quoteStatus.copy}</div>
            </>
          )}
        </Card>
        {quoteRef && approval !== "approved" && approval !== "materials_sent" && (
          <GhostButton onClick={() => persistApproval("approved")}>Approve / mark signed</GhostButton>
        )}
        {!quoteRef && (
          <PrimaryButton onClick={saveQuote} disabled={saving || priced.lines.length === 0 || belowMinimum}>
            {saving ? "Saving…" : "Save quote"}
          </PrimaryButton>
        )}
        {!signed && (
          <>
            <label style={{ fontSize: 13, color: C.textMuted }}>
              Signer name
              <input aria-label="Signer name" value={signerName} onChange={event => setSignerName(event.target.value)} style={{ ...inputStyle, width: "100%", marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 13, color: C.textMuted }}>
              Signer email
              <input aria-label="Signer email" type="email" inputMode="email" value={signerEmail} onChange={event => setSignerEmail(event.target.value)} style={{ ...inputStyle, width: "100%", marginTop: 4 }} />
            </label>
            <PrimaryButton icon={<Send size={16} />} onClick={sendForSignature} disabled={!quoteRef || sending || Boolean(envelopeId)}>
              {envelopeId ? "Signature sent" : sending ? "Sending…" : "Send for signature"}
            </PrimaryButton>
            {!docusignReady && (
              <p style={{ margin: 0, color: C.amber, fontSize: 13 }}>DocuSign needs {docusignMissing.join(", ") || "DOCUSIGN_PRIVATE_KEY"} on Vercel. Sending still marks the quote as sent for signature.</p>
            )}
            {!quoteRef && docusignReady && (
              <p style={{ margin: 0, color: C.textMuted, fontSize: 13 }}>Save the quote, then send it for signature.</p>
            )}
          </>
        )}
        {signError && <p style={{ margin: 0, color: C.red, fontSize: 13 }}>{signError}</p>}
        <GhostButton onClick={() => setMaterialsOpen(true)}>Send materials to supplier</GhostButton>
        <GhostButton icon={<FileDown size={16} />} onClick={downloadQuote} disabled={pdfBusy || priced.lines.length === 0}>
          {pdfBusy ? "Preparing PDF…" : "Download quote PDF"}
        </GhostButton>
        <GhostButton onClick={onBack}>Back to price & send</GhostButton>
        {saveError && <p style={{ margin: 0, color: C.red, fontSize: 13 }}>{saveError}</p>}
        {belowMinimum && <p style={{ margin: 0, color: C.amber, fontSize: 13 }}>Verified takeoff is {verified}%. This workspace asks for {minVerifiedPct}% before saving.</p>}
      </div>
    </div>
  );

  async function createSupplierLink() {
    const token = newSupplierToken();
    const path = supplierPath(token);
    setSupplierLink(path);
    setSupplierNote("Link created. Send it yourself. Nothing was emailed.");
    const res = await fetch("/api/supplier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        estimate_ref: quoteRef || null,
        job_name: jobName,
        supplier_name: supplierName,
        lines: materialLines,
      }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const body = res ? await res.json().catch(() => ({})) : {};
      setSupplierNote(body.error || "The link is on this page. Saving it needs the new migration.");
    }
  }

  function updateMaterial(index: number, patch: Partial<MaterialLine>) {
    setMaterialLines(current => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }
}

function downloadCsv(lines: MaterialLine[], jobName: string, siteAddress: string) {
  const blob = new Blob([materialsCsv({ jobName, siteAddress, requiredBy: "", lines })], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "materials-request.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function Money({ label, value, basis = "ex", plain, strong }: { label: string; value: number; basis?: "ex" | "inc"; plain?: boolean; strong?: boolean }) {
  const text = plain ? `$${value.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : formatMoney(value, { gst: basis });
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", fontWeight: strong ? 700 : 500, color: C.text }}>
      <span>{label}</span>
      <span style={{ fontFamily: FONT.mono }}>{text}</span>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  minHeight: 44,
  borderRadius: RADIUS.md,
  border: `1px solid ${C.border}`,
  padding: "8px 10px",
  background: C.bg,
  color: C.text,
  fontSize: 16,
  boxSizing: "border-box",
};

const linkButton: React.CSSProperties = {
  minHeight: 44,
  display: "inline-flex",
  alignItems: "center",
  padding: "0 14px",
  borderRadius: 12,
  background: C.orange,
  color: "#fff",
  fontWeight: 600,
  textDecoration: "none",
};

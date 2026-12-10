import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DollarSign, Target, Clock, CheckCircle2 } from "lucide-react";
import { C, FONT } from "../components/desktop/tokens";
import { PageHeader, Card, Footer, EmptyState } from "../components/ui/anthropic";
import { GhostButton } from "../components/ui/anthropic/Button";
import useSupabaseQuery from "../hooks/useSupabaseQuery";
import { fetchEstimates, fetchRateLibrary, fetchScans, fetchMilestoneClaimsForProject, submitMilestoneClaim, type MilestoneClaimRow } from "../services/supabaseData";
import { labourExGst, linesOf, takeoffIncGst } from "../lib/variationDiff";
import type { RateLike } from "../lib/takeoff";
import { loadAssemblies, loadLabourRate } from "../lib/assemblies";
import { priceItem } from "../lib/quoteSource";
import { loadLabourCard } from "../lib/labourRates";
import { loadPriceList } from "../lib/contractorPrices";
import type { StoredContractorPrice } from "../lib/priceFile";
import { readDetectedItems } from "../lib/scanRecord";
import { contractIsFrozen } from "../lib/estimateTotal";
import { savedContract } from "../lib/savedContract";
import { paymentSchedule } from "../lib/burndown";
import { quoteStatusFromRecord } from "../lib/quoteStatus";
import { draftInvoice, toMyobCsv, toXeroCsv, type DraftInvoice } from "../lib/invoiceExport";
import { loadDefaultMargin } from "../lib/margin";
import { milestoneAfterSave } from "../lib/progressClaim";
import { clientInvoiceTotals, contractExGst, formatMoney } from "../lib/money";
import { formatAud } from "../lib/quoteTotals";
import QueryBanner from "../components/QueryBanner";
import ListQueryNotice, { type ListLoad } from "../components/ListQueryNotice";
import { cleanDocumentName } from "../lib/documentLabel";
import AccountingConnect from "../components/desktop/AccountingConnect";

type ClaimStatus = "pending" | "invoiced_draft" | "received";

interface Milestone {
  id: string;
  label: string;
  description: string;
  amount: number;
  pct: number;
  status: ClaimStatus;
  invRef: string | null;
}

function scheduleFor(contract: number): Milestone[] {
  return paymentSchedule(contract).map(row => ({
    ...row,
    status: "pending" as const,
    invRef: null,
  }));
}

function applyClaims(base: Milestone[], claims: Array<{ milestone_id?: string; status?: string; inv_ref?: string | null }>): Milestone[] {
  return base.map(milestone => {
    const claim = claims.find(row => row.milestone_id === milestone.id);
    if (!claim) return milestone;
    const status: ClaimStatus = claim.status === "received"
      ? "received"
      : "invoiced_draft";
    return { ...milestone, status, invRef: claim.inv_ref ?? null };
  });
}

interface ProjectRow {
  id: string;
  client: string | null;
  project_name: string | null;
  value: number;
  subtotal: number;
  margin_pct: number | null;
  status: string;
  reference: string | null;
  ref: string | null;
  items: number;
  labour: number;
  lines: { description: string; qty: number; unitPrice: number; labourUnit?: number }[];
}

function projectsFrom(estimates: any[], scans: any[], rates: RateLike[] = [], priceList: StoredContractorPrice[] = []): ProjectRow[] {
  const fromEstimates: ProjectRow[] = estimates.map(row => {
    const lines = linesOf(row);
    const scan = scans.find(item => item.estimate_ref && item.estimate_ref === (row.reference || row.ref));
    const locked = savedContract({
      items: readDetectedItems(scan?.detected_items),
      subtotal: row.subtotal,
      marginPct: row.margin_pct,
      value: row.value,
      locked: contractIsFrozen(row),
    });
    return {
      id: row.id,
      client: row.client ?? null,
      project_name: row.project_name ?? null,
      value: locked.incGst,
      subtotal: Number(row.subtotal) || 0,
      margin_pct: typeof row.margin_pct === "number" ? row.margin_pct : null,
      status: row.status || "draft",
      reference: row.reference ?? null,
      ref: row.ref ?? null,
      items: lines.length,
      labour: labourExGst(lines),
      lines,
    };
  });
  const quotedRefs = new Set(fromEstimates.map(row => row.reference || row.ref).filter(Boolean));
  const fromScans: ProjectRow[] = scans
    .filter(scan => !scan.estimate_ref || !quotedRefs.has(scan.estimate_ref))
    .map(scan => {
      const assemblies = loadAssemblies();
      const labourRate = loadLabourRate();
      const lines = readDetectedItems(scan.detected_items)
        .filter(item => item.status !== "rejected" && item.qty > 0 && item.desc.trim())
        .map(item => {
          const quote = priceItem(item, rates, assemblies, labourRate, priceList, loadLabourCard());
          return { description: item.desc.trim(), qty: item.qty, unitPrice: quote.sellUnit, labourUnit: quote.labourUnit };
        });
      const subtotal = lines.reduce((sum, line) => sum + line.qty * line.unitPrice, 0);
      return {
        id: `scan-${scan.id}`,
        client: scan.client ?? null,
        project_name: scan.file_name || scan.client || "Untitled scan",
        value: takeoffIncGst(lines),
        subtotal,
        margin_pct: loadDefaultMargin(),
        status: scan.estimate_ref ? "draft" : "review",
        reference: scan.estimate_ref ?? null,
        ref: scan.estimate_ref ?? null,
        items: lines.length,
        labour: lines.reduce((sum, line) => sum + line.qty * (line.labourUnit ?? 0), 0),
        lines,
      };
    });
  return [...fromEstimates, ...fromScans];
}

export default function ProjectReportsScreen() {
  const navigate = useNavigate();
  const { data: estimates, loading, error } = useSupabaseQuery(fetchEstimates);
  const { data: scans, loading: scansLoading, error: scansError } = useSupabaseQuery(fetchScans);
  const { data: rates } = useSupabaseQuery(fetchRateLibrary);
  const priceList = loadPriceList();
  const projects = useMemo(
    () => projectsFrom(estimates, scans, rates as RateLike[], priceList),
    [estimates, scans, rates, priceList],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = projects.find(row => row.id === selectedId) ?? projects[0] ?? null;
  const projectKey = selected ? (selected.reference || selected.ref || selected.project_name || selected.id) : "";
  const [claims, setClaims] = useState<MilestoneClaimRow[]>([]);
  const [claimsLoading, setClaimsLoading] = useState(false);
  const [claimsLoad, setClaimsLoad] = useState<ListLoad>("loading");
  const [claimsAttempt, setClaimsAttempt] = useState(0);

  useEffect(() => {
    if (!projectKey) {
      setClaims([]);
      setClaimsLoad("empty");
      setClaimsLoading(false);
      return;
    }
    let cancelled = false;
    setClaimsLoading(true);
    setClaimsLoad("loading");
    fetchMilestoneClaimsForProject(projectKey).then(({ data, error: claimsError }) => {
      if (cancelled) return;
      if (claimsError) {
        console.error("[ElectraScan] milestone claims failed", claimsError);
        setClaimsLoad("error");
        setClaimsLoading(false);
        return;
      }
      const rows = (data as MilestoneClaimRow[] | null) ?? [];
      setClaims(rows);
      setClaimsLoad(rows.length > 0 ? "ready" : "empty");
      setClaimsLoading(false);
    });
    return () => { cancelled = true; };
  }, [projectKey, claimsAttempt]);

  const contract = contractExGst(Number(selected?.value) || 0);
  const [localClaims, setLocalClaims] = useState<Record<string, Milestone[]>>({});
  const milestones = useMemo(() => {
    const saved = localClaims[projectKey];
    if (saved) return saved;
    return applyClaims(scheduleFor(contract), claims as Array<{ milestone_id?: string; status?: string; inv_ref?: string | null }>);
  }, [claims, contract, localClaims, projectKey]);

  const [submitting, setSubmitting] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<DraftInvoice[]>([]);

  const claimedTotal = milestones
    .filter(milestone => milestone.status !== "pending")
    .reduce((sum, milestone) => sum + milestone.amount, 0);

  async function submit(milestone: Milestone) {
    if (!projectKey) return;
    setSubmitting(milestone.id);
    setClaimError(null);
    const result = await submitMilestoneClaim(projectKey, milestone.id, milestone.label, milestone.amount);
    const next = milestoneAfterSave(milestone, result, {
      status: "invoiced_draft",
      invRef: result.invRef,
    });
    if (next === milestone) {
      console.error("[ElectraScan] claim was not saved", result.error);
      setClaimError("The claim was not saved, so it stays ready to submit.");
      setSubmitting(null);
      return;
    }
    setLocalClaims(prev => ({
      ...prev,
      [projectKey]: milestones.map(row => row.id === milestone.id ? next : row),
    }));
    const invoice = draftInvoice({
      source: "milestone",
      sourceRef: milestone.id,
      jobName: selected?.project_name || projectKey,
      clientName: selected?.client || "",
      description: milestone.label,
      amountExGst: milestone.amount,
    });
    setInvoices(current => [...current.filter(row => row.id !== invoice.id), invoice]);
    fetch("/api/beta/records?kind=invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: invoice.source,
        source_ref: invoice.sourceRef,
        job_name: invoice.jobName,
        client_name: invoice.clientName,
        amount: invoice.amount,
        tax: invoice.tax,
        status: "draft",
        lines: invoice.lines,
      }),
    }).catch(() => undefined);
    setSubmitting(null);
  }

  const pageLoading = loading || scansLoading;
  const pageError = error || scansError;

  if (!pageLoading && projects.length === 0) {
    return (
      <div className="anim-in">
        <PageHeader
          crumb="Project reports"
          title="Project reports"
          sub="Cost and claim figures come from saved estimates. There are none yet."
        />
        <QueryBanner loading={pageLoading} error={pageError} noun="projects" />
        <EmptyState
          title="No projects yet"
          body="Save a quote from a scan and it will show here as a project, with a claim schedule based on that contract value."
          ctaLabel="Upload plan"
          onCta={() => navigate("/detection/new")}
        />
        <Footer />
      </div>
    );
  }

  const fromQuote = selected?.status !== "review";
  const marginPct = typeof selected?.margin_pct === "number" ? selected.margin_pct : loadDefaultMargin();
  const marginDollars = Math.round((Number(selected?.subtotal) || 0) * (marginPct / 100));

  return (
    <div className="anim-in">
      <QueryBanner loading={pageLoading || claimsLoading} error={pageError} noun="projects" />
      <PageHeader
        crumb="Project reports"
        title={cleanDocumentName(selected?.project_name) || selected?.client || "Project"}
        sub={[
          selected?.client,
          projectKey,
          selected?.status === "review"
            ? "Figures are from this saved takeoff. The quote has not been sent."
            : "Figures are from this saved quote.",
        ].filter(Boolean).join(" · ")}
      />

      {projects.length > 1 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
          {projects.map(row => (
            <button
              key={row.id}
              type="button"
              onClick={() => setSelectedId(row.id)}
              style={{
                minHeight: 40,
                borderRadius: 999,
                padding: "0 14px",
                fontWeight: 600,
                background: (selected?.id === row.id) ? C.ink : C.bgCard,
                color: (selected?.id === row.id) ? "#fff" : C.text,
                border: `1px solid ${C.border}`,
              }}
            >
              {row.reference || row.ref || row.project_name || "Project"}
            </button>
          ))}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 20 }}>
        <Mini label="Contract value" value={pageLoading ? "—" : formatMoney(contract, { gst: "ex" })} hint={selected?.status === "review" ? "Takeoff ex GST, quote not sent" : "Quoted contract ex GST"} icon={<DollarSign size={16} />} />
        <Mini label="Materials" value={pageLoading ? "—" : formatMoney(Number(selected?.subtotal) || 0, { gst: "ex" })} hint={`${selected?.items ?? 0} priced lines, ex GST`} icon={<DollarSign size={16} />} />
        <Mini label="Labour" value={pageLoading ? "—" : formatMoney(Number(selected?.labour) || 0, { gst: "ex" })} hint="Included in the assembly sell price, ex GST" icon={<DollarSign size={16} />} />
        <Mini label="Claimed" value={formatMoney(claimedTotal, { gst: "ex" })} hint="Saved claims, ex GST" icon={<CheckCircle2 size={16} />} />
        <Mini
          label={fromQuote ? "Quoted margin" : "Takeoff markup"}
          value={pageLoading ? "—" : formatMoney(marginDollars, { gst: "ex" })}
          hint={fromQuote ? `${marginPct}% from the estimate, ex GST` : `${marginPct}% on materials, quote not saved, ex GST`}
          icon={<Target size={16} />}
        />
        <Mini label="Status" value={selected ? quoteStatusFromRecord(selected).label : "—"} hint={selected ? quoteStatusFromRecord(selected).copy : "Estimate status"} icon={<Clock size={16} />} />
      </div>

      <ListQueryNotice
        listKey="claims"
        status={claimsLoad}
        noun="milestone claims"
        emptyText="No milestone claims saved yet."
        onRetry={() => setClaimsAttempt(n => n + 1)}
      />
      {claimError && (
        <p role="alert" style={{ color: "#9F1239", fontSize: 14 }}>{claimError}</p>
      )}

      <Card style={{ padding: 22 }}>
        <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Progress payments</h2>
        <p style={{ margin: "0 0 16px", color: C.textMuted, fontSize: 14 }}>
          Deposit through retention, split from this contract. A claim moves to invoiced draft only after it is stored. A failed save leaves it pending.
        </p>
        {milestones.map(milestone => (
          <div key={milestone.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 0", borderTop: `1px solid ${C.border}` }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{milestone.label}</div>
              <div style={{ fontSize: 13, color: C.textMuted }}>{milestone.description} · {milestone.pct}%</div>
            </div>
            <div style={{ fontFamily: FONT.mono, fontWeight: 600 }}>{formatMoney(milestone.amount, { gst: "ex" })}</div>
            <div style={{ width: 120, fontSize: 13, color: C.textMuted }}>
              {milestone.status === "pending" ? "Pending" : milestone.status === "received" ? "Received" : `Draft ${milestone.invRef || ""}`}
            </div>
            {milestone.status === "pending" && (
              <GhostButton disabled={submitting === milestone.id} onClick={() => submit(milestone)}>
                {submitting === milestone.id ? "Saving…" : "Submit claim"}
              </GhostButton>
            )}
          </div>
        ))}
      </Card>

      {invoices.length > 0 && (
        <Card style={{ padding: 22, marginTop: 16 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Draft invoices</h2>
          <p style={{ margin: "0 0 12px", color: C.textMuted, fontSize: 14 }}>
            An approved claim creates a draft here. Download the Xero or MYOB CSV now. A Xero push stays off until XERO_CLIENT_ID, XERO_CLIENT_SECRET, and XERO_REDIRECT_URI exist. MYOB has no invoice handler yet.
          </p>
          {invoices.map(invoice => (
            <div key={invoice.id} style={{ padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
              <ClientInvoice invoice={invoice} />
            </div>
          ))}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            <GhostButton onClick={() => downloadText("invoices-xero.csv", toXeroCsv(invoices))}>Download Xero CSV</GhostButton>
            <GhostButton onClick={() => downloadText("invoices-myob.csv", toMyobCsv(invoices))}>Download MYOB CSV</GhostButton>
          </div>
        </Card>
      )}

      <Resources projectKey={projectKey} />

      <Card style={{ padding: 22, marginTop: 16 }}>
        <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Project breakdown</h2>
        <p style={{ margin: "0 0 12px", color: C.textMuted, fontSize: 14 }}>
          Priced lines from this takeoff. Rejected detections are not included.
        </p>
        {(selected?.lines ?? []).length === 0 ? (
          <p style={{ color: C.textMuted }}>No priced lines on this project yet.</p>
        ) : (selected?.lines ?? []).map(line => (
          <div key={line.description} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderTop: `1px solid ${C.border}` }}>
            <span>
              <span style={{ fontWeight: 600 }}>{line.description}</span>
              <span style={{ display: "block", color: C.textMuted, fontSize: 13 }}>
                {line.qty} × {formatMoney(line.unitPrice, { gst: "ex" })} materials · {formatMoney(line.labourUnit ?? 0, { gst: "ex" })} labour each
              </span>
            </span>
            <span style={{ fontFamily: FONT.mono, fontWeight: 600 }}>{formatMoney(line.qty * line.unitPrice, { gst: "ex" })}</span>
          </div>
        ))}
      </Card>

      <div style={{ marginTop: 16 }}>
        <AccountingConnect />
      </div>
      <Footer />
    </div>
  );
}

function ClientInvoice({ invoice }: { invoice: DraftInvoice }) {
  const tax = clientInvoiceTotals(invoice.amount);
  return (
    <div>
      <div>{invoice.jobName} · {invoice.sourceRef} · draft</div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 6 }}>
        <span>Subtotal ex GST</span>
        <span style={{ fontFamily: FONT.mono }}>{formatMoney(tax.exGst, { gst: "ex" })}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
        <span>GST (10%)</span>
        <span style={{ fontFamily: FONT.mono }}>${formatAud(tax.gst)}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontWeight: 700 }}>
        <span>Total inc GST</span>
        <span style={{ fontFamily: FONT.mono }}>{formatMoney(tax.incGst, { gst: "inc" })}</span>
      </div>
    </div>
  );
}

function Resources({ projectKey }: { projectKey: string }) {
  const storageKey = `es-crew:${projectKey}`;
  const [rows, setRows] = useState<{ id: string; name: string; role: string; hours: number }[]>([]);
  const [name, setName] = useState("");
  const [role, setRole] = useState("Electrician");
  const [hours, setHours] = useState("");

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      setRows(Array.isArray(saved) ? saved : []);
    } catch {
      setRows([]);
    }
  }, [storageKey]);

  function save(next: typeof rows) {
    setRows(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  }

  return (
    <Card style={{ padding: 22, marginTop: 16 }}>
      <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Resources</h2>
      <p style={{ margin: "0 0 12px", color: C.textMuted, fontSize: 14 }}>
        Crew and hours for this job. Nothing is invented from a sample week.
      </p>
      {rows.length === 0 && <p style={{ color: C.textMuted, fontSize: 14 }}>No crew allocated yet.</p>}
      {rows.map(row => (
        <div key={row.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
          <span><strong>{row.name}</strong> · {row.role}</span>
          <span style={{ fontFamily: FONT.mono }}>{row.hours} h</span>
        </div>
      ))}
      <form
        onSubmit={event => {
          event.preventDefault();
          const parsed = Number(hours);
          if (!name.trim() || !(parsed > 0)) return;
          save([...rows, { id: `${Date.now()}`, name: name.trim(), role: role.trim() || "Electrician", hours: parsed }]);
          setName("");
          setHours("");
        }}
        style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}
      >
        <input aria-label="Crew name" value={name} onChange={event => setName(event.target.value)} placeholder="Name" style={fieldStyle} />
        <input aria-label="Crew role" value={role} onChange={event => setRole(event.target.value)} placeholder="Role" style={fieldStyle} />
        <input aria-label="Crew hours" inputMode="numeric" value={hours} onChange={event => setHours(event.target.value)} placeholder="Hours" style={{ ...fieldStyle, width: 100 }} />
        <GhostButton type="submit">Add crew</GhostButton>
      </form>
    </Card>
  );
}

function downloadText(name: string, contents: string) {
  const blob = new Blob([contents], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

const fieldStyle: React.CSSProperties = {
  minHeight: 44,
  borderRadius: 10,
  border: `1px solid ${C.border}`,
  padding: "0 12px",
  background: C.bg,
  color: C.text,
};

function Mini({ label, value, hint, icon }: { label: string; value: string; hint: string; icon: React.ReactNode }) {
  return (
    <Card style={{ padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", color: C.textMuted, fontSize: 13 }}>
        <span>{label}</span>{icon}
      </div>
      <div style={{ marginTop: 8, fontSize: 22, fontWeight: 700 }}>{value}</div>
      <div style={{ fontSize: 12, color: C.textMuted }}>{hint}</div>
    </Card>
  );
}

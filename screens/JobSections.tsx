import React, { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { C, FONT } from "../components/desktop/tokens";
import { Card } from "../components/ui/anthropic";
import { formatMoney } from "../lib/money";
import { quoteStatusFromRecord } from "../lib/quoteStatus";
import { paymentSchedule } from "../lib/burndown";
import { readScopeFromEstimate } from "../lib/scopeOfWorks";
import { ScopePreview } from "../components/desktop/ScopeOfWorksCard";
import type { JobOutletContext } from "../components/desktop/JobFrame";
import { claimWriteContext, fetchMilestoneClaimsForProject } from "../services/supabaseData";
import { progressClaimInsert } from "../lib/milestoneClaimWrite";
import { REPORT_STATUS_LABEL, reportClaimStatus, type ReportClaimStatus } from "../lib/reportMilestone";
import { latestClaimsByMilestone, milestoneAction, nextMilestoneCta } from "../lib/milestoneActivation";

function useJob() {
  return useOutletContext<JobOutletContext>();
}

export function JobEstimateTab() {
  const job = useJob();
  return (
    <Card style={{ padding: 18 }}>
      <h2 style={{ marginTop: 0, fontFamily: FONT.heading }}>Estimate</h2>
      <p style={{ color: C.textMuted }}>
        {job.reference || "No estimate saved yet"} · {job.margin}% margin · {formatMoney(job.contractExGst, { gst: "ex" })}
      </p>
      <p>{quoteStatusFromRecord(job.approval ? { approval_status: job.approval } : null).copy}</p>
      {job.scanId ? (
        <Link to={`/detection/${job.scanId}?estimate=${encodeURIComponent(job.reference || job.estimateId || "")}`} style={action}>Open estimate</Link>
      ) : (
        <p>Upload a plan before there is an estimate to open.</p>
      )}
    </Card>
  );
}

export function JobScopeTab() {
  const job = useJob();
  const scope = readScopeFromEstimate(job.estimate);
  return (
    <Card style={{ padding: 18 }}>
      <h2 style={{ marginTop: 0, fontFamily: FONT.heading }}>Scope</h2>
      {scope ? <ScopePreview scope={scope} /> : (
        <p style={{ color: C.textMuted }}>
          No scope has been saved on this estimate yet.
          {job.scanId ? <> <Link to={`/detection/${job.scanId}`}>Open the estimate</Link> to write one.</> : null}
        </p>
      )}
    </Card>
  );
}

export function JobMilestonesTab() {
  const job = useJob();
  const params = useParams();
  const jobKey = decodeURIComponent(params.jobKey || "");
  const projectId = job.reference || jobKey;
  const scheduled = useMemo(() => paymentSchedule(job.contractExGst), [job.contractExGst]);
  const [claims, setClaims] = useState<Array<{ milestone_id?: string; status?: string; inv_ref?: string | null }>>([]);
  const [note, setNote] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!projectId) return;
    fetchMilestoneClaimsForProject(projectId).then(({ data }) => {
      if (cancelled) return;
      setClaims(latestClaimsByMilestone((data as Array<{ milestone_id?: string; status?: string; inv_ref?: string | null }> | null) ?? []));
    });
    return () => { cancelled = true; };
  }, [projectId]);

  const rows = scheduled.map(row => {
    const claim = claims.find(item => item.milestone_id === row.id);
    const status = reportClaimStatus({
      retention: row.id === "retention",
      stored: claim?.status,
    });
    return {
      ...row,
      retention: row.id === "retention",
      status,
      invoiceRef: claim?.inv_ref || "",
    };
  });
  const next = nextMilestoneCta({ approved: job.approved, rows });

  async function writeClaim(row: { id: string; label: string; amount: number }, status: "ready" | "draft", invRef: string) {
    const actor = await claimWriteContext();
    if (!actor.tenantId) {
      setNote(actor.error || (status === "ready" ? "This milestone could not be activated." : "This claim could not be submitted."));
      return false;
    }
    setBusyId(row.id);
    setClaims(current => [...current.filter(item => item.milestone_id !== row.id), { milestone_id: row.id, status, inv_ref: invRef || null }]);
    const res = await fetch("/api/beta/records?kind=claims", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(progressClaimInsert({
        projectId,
        milestoneId: row.id,
        milestoneLabel: row.label,
        amount: row.amount,
        invRef,
        status,
        tenantId: actor.tenantId,
        ownerId: actor.ownerId,
      })),
    }).catch(() => null);
    setBusyId(null);
    if (!res || !res.ok) {
      const body = res ? await res.json().catch(() => ({})) : {};
      const message = typeof body.error === "string" && body.error.trim() ? body.error : `${row.label} is marked in this browser until the claim list accepts it.`;
      setNote(message);
      return false;
    }
    return true;
  }

  async function activateMilestone(row: { id: string; label: string; amount: number }) {
    const saved = await writeClaim(row, "ready", "");
    if (saved) setNote(`${row.label} is ready to claim. Submit the claim when you want the draft invoice.`);
  }

  async function submitClaim(row: { id: string; label: string; amount: number }) {
    const invRef = `INV-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const saved = await writeClaim(row, "draft", invRef);
    if (saved) setNote(`${row.label} submitted. The claim stays on this job after a reload.`);
  }

  return (
    <Card style={{ padding: 18 }}>
      <h2 style={{ marginTop: 0, fontFamily: FONT.heading }}>Milestones</h2>
      <p style={{ color: C.textMuted }}>
        Planned shares of the {formatMoney(job.contractExGst, { gst: "ex" })} contract.
        {job.approved
          ? " Initiate the deposit to start progress, then activate each later stage in order."
          : " Approve this quote before initiating milestone progress."}
      </p>
      {note && <p role="status" style={{ color: C.ink, background: C.bg, borderRadius: 12, padding: "12px 14px" }}>{note}</p>}
      {next?.action.kind === "blocked" && (
        <p role="status" style={{ color: C.ink, background: C.amberSoft, borderRadius: 12, padding: "12px 14px" }}>{next.action.reason}</p>
      )}
      {next?.action.kind === "activate" && (
        <p>
          <button type="button" disabled={busyId === next.row.id} onClick={() => void activateMilestone(next.row)} style={action}>
            {next.action.label}
          </button>
        </p>
      )}
      {next?.action.kind === "claim" && (
        <p>
          <button type="button" disabled={busyId === next.row.id} onClick={() => void submitClaim(next.row)} style={{ ...action, background: C.amber }}>
            {next.action.label}
          </button>
        </p>
      )}
      {rows.map(row => {
        const milestoneActionState = milestoneAction({ approved: job.approved, row, rows });
        return (
          <div key={row.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "12px 0", borderTop: `1px solid ${C.border}`, flexWrap: "wrap", alignItems: "center" }}>
            <div>
              <div style={{ fontWeight: 700 }}>{row.label}</div>
              <div style={{ fontSize: 13, color: C.textMuted }}>{row.description}</div>
              <div style={{ fontSize: 13, color: C.textMuted }}>
                {row.retention ? "Retention holdback" : REPORT_STATUS_LABEL[row.status as ReportClaimStatus]}
                {row.invoiceRef ? ` · ${row.invoiceRef}` : ""}
              </div>
              {milestoneActionState.kind === "blocked" && (
                <div style={{ fontSize: 12, color: C.textMuted, marginTop: 4 }}>{milestoneActionState.reason}</div>
              )}
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8 }}>
              <div style={{ fontFamily: FONT.mono, fontWeight: 700 }}>{formatMoney(row.amount, { gst: "ex" })} · {row.pct}%</div>
              {milestoneActionState.kind === "activate" && (
                <button type="button" disabled={busyId === row.id} onClick={() => void activateMilestone(row)} style={action}>
                  {milestoneActionState.label}
                </button>
              )}
              {milestoneActionState.kind === "claim" && (
                <button type="button" disabled={busyId === row.id} onClick={() => void submitClaim(row)} style={{ ...action, background: C.amber }}>
                  {milestoneActionState.label}
                </button>
              )}
            </div>
          </div>
        );
      })}
      <p><Link to="../burndown?tab=milestones">Open milestone claims</Link></p>
    </Card>
  );
}

export function JobDocumentsTab() {
  const job = useJob();
  return (
    <Card style={{ padding: 18 }}>
      <h2 style={{ marginTop: 0, fontFamily: FONT.heading }}>Documents</h2>
      <ul style={{ paddingLeft: 18, lineHeight: 1.7 }}>
        <li>Drawing: {job.drawing || "No drawing file on this job"}</li>
        <li>Estimate: {job.reference || "Not saved"}</li>
      </ul>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        {job.scanId && <Link to={`/detection/${job.scanId}`} style={action}>Open plan</Link>}
        {job.reference && <Link to={`/approvals?estimate=${encodeURIComponent(job.reference)}`} style={action}>Open approval</Link>}
      </div>
    </Card>
  );
}

const action: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  padding: "0 14px",
  borderRadius: 10,
  background: C.orange,
  color: "#fff",
  fontWeight: 700,
  textDecoration: "none",
  border: "none",
  cursor: "pointer",
};

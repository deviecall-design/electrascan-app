import React, { useMemo, useState } from "react";
import { Link, NavLink, Outlet, useParams } from "react-router-dom";
import { C, FONT } from "./tokens";
import useSupabaseQuery from "../../hooks/useSupabaseQuery";
import { fetchEstimates, fetchScans } from "../../services/supabaseData";
import { readDetectedItems } from "../../lib/scanRecord";
import { resolveJobTarget } from "../../lib/jobLink";
import { estimateTotal } from "../../lib/estimateTotal";
import { indexRows, readLocalDocumentLabels } from "../../lib/documentLabel";
import { saveDocumentLabel } from "../../services/documentLabel";
import RenameLabel from "./RenameLabel";
import { approvalFromRow } from "../../lib/approvalStatus";
import { workflowStageIndex } from "../../lib/workflowStage";
import StagePipeline from "./StagePipeline";
import QueryBanner from "../QueryBanner";

const TABS = [
  ["estimate", "Estimate"],
  ["scope", "Scope"],
  ["burndown", "Burndown"],
  ["milestones", "Milestones"],
  ["documents", "Documents"],
] as const;

export interface JobOutletContext {
  embedded: true;
  name: string;
  reference: string;
  scanId?: string;
  contract: number;
  contractExGst: number;
  margin: number;
  approved: boolean;
  approval: string;
  drawing: string;
  estimateId?: string;
  estimate: { scope_of_works?: unknown; line_items?: unknown; client?: string | null; project_name?: string | null; drawing_file?: string | null } | null;
}

export default function JobFrame() {
  const params = useParams();
  const jobKey = decodeURIComponent(params.jobKey || "");
  const { data: scans, loading, error, reload: reloadScans } = useSupabaseQuery(fetchScans);
  const { data: estimates, loading: estimatesLoading, error: estimatesError, reload: reloadEstimates } = useSupabaseQuery(fetchEstimates);
  const [localTick, setLocalTick] = useState(0);
  const job = useMemo(() => {
    const resolved = resolveJobTarget(jobKey, scans as never[], estimates as never[]);
    const estimate = resolved.estimate as JobOutletContext["estimate"] & { id?: string; margin_pct?: number | null; approval_status?: string | null; status?: string | null; reference?: string | null; ref?: string | null } | null;
    const scan = resolved.scans[0] as { id?: string; file_name?: string | null; client?: string | null; detected_items?: unknown } | undefined;
    const labels = indexRows(estimates as Array<Record<string, unknown>>, scans as Array<Record<string, unknown>>, readLocalDocumentLabels());
    const items = resolved.scans.flatMap(row => readDetectedItems((row as { detected_items?: unknown }).detected_items));
    const total = estimateTotal({
      items,
      subtotal: (estimate as { subtotal?: number | null } | null)?.subtotal,
      marginPct: estimate?.margin_pct,
      value: (estimate as { value?: number | null } | null)?.value,
    });
    const margin = total.marginPct;
    const approval = estimate ? approvalFromRow(estimate) : "";
    const reference = estimate?.reference || estimate?.ref || scan && (scan as { estimate_ref?: string }).estimate_ref || "";
    return {
      found: Boolean(estimate || scan),
      embedded: true as const,
      name: (reference && labels.byReference[reference]) || (estimate?.id && labels.byEstimateId[estimate.id]) || (scan?.id && labels.byScanId[scan.id]) || "Untitled plan",
      estimateId: estimate?.id,
      reference,
      scanId: scan?.id,
      contract: total.incGst,
      contractExGst: total.contractExGst,
      margin,
      approved: approval === "approved" || approval === "materials_sent",
      approval,
      drawing: estimate?.drawing_file || scan?.file_name || "",
      estimate,
      stage: workflowStageIndex({ approval, hasEstimate: Boolean(estimate) }),
    };
  }, [jobKey, scans, estimates, localTick]);

  const base = `/jobs/${encodeURIComponent(jobKey)}`;
  const pending = loading || estimatesLoading;
  const failed = error || estimatesError;

  return (
    <div className="anim-in">
      <QueryBanner
        loading={pending}
        error={failed}
        noun="the job"
        onRetry={() => {
          reloadScans();
          reloadEstimates();
        }}
      />
      {!pending && !failed && !job.found && (
        <p role="status" style={{ color: C.textMuted }}>This job is not in the saved list.</p>
      )}
      {!pending && !failed && job.found && (
      <>
      <nav aria-label="Breadcrumb" style={{ display: "flex", flexWrap: "wrap", gap: 6, fontSize: 13, color: C.textMuted, marginBottom: 8 }}>
        <Link to="/jobs">Jobs</Link>
        <span>/</span>
        <span style={{ color: C.text, fontWeight: 650 }}>{job.name}</span>
      </nav>
      <header style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div>
          <h1 style={{ margin: 0, fontFamily: FONT.heading, fontSize: 28, letterSpacing: "-0.03em", overflowWrap: "anywhere" }}>{job.name}</h1>
          <p style={{ margin: "6px 0 0", color: C.textMuted }}>{job.reference || "No estimate linked yet"}</p>
          <RenameLabel
            label={job.name}
            onSave={async next => {
              await saveDocumentLabel({
                label: next,
                reference: job.reference,
                estimateId: job.estimateId,
                scanId: job.scanId,
              });
              setLocalTick(tick => tick + 1);
            }}
          />
          <StagePipeline index={job.stage} />
        </div>
      </header>
      <nav aria-label="Job sections" className="es-job-tabs" style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "16px 0" }}>
        {TABS.map(([path, label]) => (
          <NavLink
            key={path}
            to={`${base}/${path}`}
            style={({ isActive }) => ({
              display: "inline-flex",
              alignItems: "center",
              minHeight: 44,
              padding: "0 14px",
              borderRadius: 999,
              textDecoration: "none",
              fontWeight: 700,
              background: isActive ? C.ink : C.bgCard,
              color: isActive ? "#fff" : C.text,
              border: `1px solid ${isActive ? C.ink : C.border}`,
            })}
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Outlet context={job satisfies JobOutletContext} />
      </>
      )}
    </div>
  );
}

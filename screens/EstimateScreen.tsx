import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { C } from "../components/desktop/tokens";
import {
  PageHeader,
  Card,
  MiniStat,
  Footer,
  StatusPill,
  Th,
  Td,
  EmptyState,
} from "../components/ui/anthropic";
import { PrimaryButton } from "../components/ui/anthropic/Button";
import useSupabaseQuery from "../hooks/useSupabaseQuery";
import { fetchEstimates, fetchScans } from "../services/supabaseData";
import { readDetectedItems } from "../lib/scanRecord";
import { quoteContract } from "../lib/estimateTotal";
import { formatMoney } from "../lib/money";
import {
  computeDashboardMoneyStats,
  estimateDisplayRef,
  daysSinceSent,
} from "../lib/estimateMoney";
import QueryBanner from "../components/QueryBanner";
import { indexRows, readLocalDocumentLabels } from "../lib/documentLabel";
import { saveDocumentLabel } from "../services/documentLabel";
import RenameLabel from "../components/desktop/RenameLabel";
import { verifiedFromEstimate } from "../lib/takeoff";
import { quoteStatusFromRecord } from "../lib/quoteStatus";
import { tenantBrandName } from "../services/companyProfile";

const ESTIMATE_FILTERS = [
  ["All", "All"],
  ["Draft", "draft"],
  ["Sent", "sent"],
  ["Viewed", "viewed"],
  ["Approved", "approved"],
] as const;

type EstimateFilter = (typeof ESTIMATE_FILTERS)[number][1];

export default function EstimateScreen() {
  const navigate = useNavigate();
  const brand = tenantBrandName();
  const { data: liveEstimates, loading, error } = useSupabaseQuery(fetchEstimates);
  const { data: scans } = useSupabaseQuery(fetchScans);

  const stats = useMemo(
    () => computeDashboardMoneyStats(liveEstimates),
    [liveEstimates],
  );
  const [filter, setFilter] = useState<EstimateFilter>("All");
  const filterCounts = useMemo(() => {
    const counts: Record<EstimateFilter, number> = {
      All: liveEstimates.length,
      draft: 0,
      sent: 0,
      viewed: 0,
      approved: 0,
    };
    for (const row of liveEstimates as Array<{ status?: string | null }>) {
      if (row.status === "draft" || row.status === "sent" || row.status === "viewed" || row.status === "approved") {
        counts[row.status] += 1;
      }
    }
    return counts;
  }, [liveEstimates]);
  const [localTick, setLocalTick] = useState(0);
  const labels = useMemo(
    () => indexRows(liveEstimates as Array<Record<string, unknown>>, [], readLocalDocumentLabels()),
    [liveEstimates, localTick],
  );
  const drafted = liveEstimates.length;
  const sentCount = liveEstimates.filter((e: any) => e.status === "sent").length;
  const approvedCount = liveEstimates.filter((e: any) => e.status === "approved").length;
  const empty = !loading && liveEstimates.length === 0;

  return (
    <div className="anim-in">
      <PageHeader
        title="Estimates"
        sub={`Every quote saved for ${brand}. Value is ex GST. GST is added on the estimate total. New estimates start from a scan.`}
        cta={
          <PrimaryButton icon={<Plus size={15} />} onClick={() => navigate("/estimate/new")}>
            {empty ? "Upload plan" : "New estimate"}
          </PrimaryButton>
        }
      />

      <QueryBanner loading={loading} error={error} noun="estimates" />

      {!empty && (
        <div className="es-stat-grid" style={{ marginBottom: 18 }}>
          <MiniStat label="Drafted"   v={loading ? "—" : String(drafted)} />
          <MiniStat label="Sent"      v={loading ? "—" : String(sentCount)}     tint={C.blue} />
          <MiniStat label="Approved"  v={loading ? "—" : String(approvedCount)} tint={C.green} />
          <MiniStat label="Win value" v={loading ? "—" : formatMoney(stats.wonExGst, { gst: "ex" })} tint={C.green} />
        </div>
      )}

      {!loading && !empty && (
        <div role="group" aria-label="Filter estimates" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
          {ESTIMATE_FILTERS.map(([label, value]) => {
            const selected = filter === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={selected}
                onClick={() => setFilter(value)}
                style={{
                  minHeight: 40,
                  borderRadius: 999,
                  padding: "0 12px 0 16px",
                  fontWeight: 600,
                  fontSize: 14,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  background: selected ? C.ink : C.bgCard,
                  color: selected ? "#fff" : C.textMuted,
                  border: selected ? "none" : `1px solid ${C.border}`,
                }}
              >
                {label}
                <span
                  style={{
                    minWidth: 22,
                    height: 22,
                    padding: "0 6px",
                    borderRadius: 999,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 12,
                    fontWeight: 700,
                    background: selected ? "rgba(255,255,255,0.2)" : C.bgSoft,
                    color: selected ? "#fff" : C.text,
                  }}
                >
                  {filterCounts[value]}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {loading ? (
        <Card>
          <div style={{ padding: 18, color: C.textMuted, fontStyle: "italic", fontSize: 14 }}>
            Loading estimates…
          </div>
        </Card>
      ) : empty ? (
        <EmptyState
          title="No estimates yet"
          body="Upload a floor plan, review the takeoff, then send the quote. Saved quotes land here with ex GST totals."
          ctaLabel="Upload plan"
          onCta={() => navigate("/detection/new")}
        />
      ) : (
        <Card>
          <table className="es-data-table" style={{ width: "100%", fontSize: 14 }}>
            <thead>
              <tr style={{ backgroundColor: C.bg, borderBottom: `1px solid ${C.border}` }}>
                <Th>Plan</Th>
                <Th>Reference</Th>
                <Th align="right">Value (ex GST)</Th>
                <Th>Verified</Th>
                <Th>Status</Th>
                <Th align="right">Sent</Th>
              </tr>
            </thead>
            <tbody>
              {liveEstimates.filter((e: any) => filter === "All" || e.status === filter).map((e: any) => {
                const days = daysSinceSent(e);
                const quoteStatus = quoteStatusFromRecord(e);
                return (
                  <tr
                    key={e.id ?? e.reference ?? e.ref ?? e.r}
                    className="es-row"
                    style={{
                      borderTop: `1px solid ${C.border}`,
                      transition: "background-color 120ms",
                    }}
                  >
                    <Td label="Plan">
                      <div style={{ fontWeight: 700, overflowWrap: "anywhere" }}>
                        {labels.byReference[estimateDisplayRef(e)] || labels.byEstimateId[e.id] || estimateDisplayRef(e)}
                      </div>
                      <RenameLabel
                        label={labels.byReference[estimateDisplayRef(e)] || estimateDisplayRef(e)}
                        onSave={async next => {
                          const saved = await saveDocumentLabel({ label: next, reference: estimateDisplayRef(e), estimateId: e.id });
                          setLocalTick(tick => tick + 1);
                          return saved;
                        }}
                      />
                    </Td>
                    <Td mono label="Reference">
                      <span style={{ fontWeight: 500, fontSize: 13, letterSpacing: "-0.01em", color: C.textMuted }}>
                        {estimateDisplayRef(e)}
                      </span>
                    </Td>
                    <Td align="right" mono label="Value">
                      <span style={{ fontWeight: 500 }}>{formatMoney(quoteContract(e, readDetectedItems((scans as Array<{ estimate_ref?: string | null; detected_items?: unknown }>).find(scan => scan.estimate_ref === estimateDisplayRef(e))?.detected_items)).contractExGst, { gst: "ex" })}</span>
                    </Td>
                    <Td label="Verified">
                      {verifiedFromEstimate(e) == null ? "—" : `Takeoff ${verifiedFromEstimate(e)}% verified`}
                    </Td>
                    <Td label="Status">
                      <StatusPill record={e} />
                      <div style={{ marginTop: 4, fontSize: 12, color: C.textMuted }}>{quoteStatus.copy}</div>
                    </Td>
                    <Td align="right" muted label="Sent">
                      <span style={{ fontStyle: "italic", fontSize: 13 }}>
                        {days == null ? "—" : `${days}d ago`}
                      </span>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      <Footer />
    </div>
  );
}

/**
 * Status pill for a saved quote. The words come from quoteStatusFromRecord
 * so lists, badges, and Price and send share one label.
 */

import React from "react";
import { CheckCircle2, Send, FileEdit } from "lucide-react";
import { C, FONT } from "../../desktop/tokens";
import { quoteStatusFromRecord, type QuoteStatusState } from "../../../lib/quoteStatus";

export type EstimateStatus = "approved" | "sent" | "viewed" | "draft";

interface StatusPillProps {
  status?: EstimateStatus | string;
  record?: { approval_status?: string | null; status?: string | null } | null;
}

const TONE: Record<QuoteStatusState, { bg: string; fg: string; icon: React.ReactNode }> = {
  unsaved: { bg: C.bgSoft, fg: C.textSubtle, icon: <FileEdit size={11} /> },
  ready_for_approval: { bg: C.bgSoft, fg: C.textSubtle, icon: <FileEdit size={11} /> },
  sent_for_signature: { bg: C.blueSoft, fg: C.blue, icon: <Send size={11} /> },
  approved: { bg: C.greenSoft, fg: C.green, icon: <CheckCircle2 size={11} /> },
  materials_sent: { bg: C.greenSoft, fg: C.green, icon: <CheckCircle2 size={11} /> },
  returned: { bg: "#fff1f2", fg: "#9f1239", icon: <FileEdit size={11} /> },
};

export default function StatusPill({ status, record }: StatusPillProps) {
  const quote = quoteStatusFromRecord(record ?? (status ? { status } : null));
  const conf = TONE[quote.state];

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        fontFamily: FONT.heading,
        fontSize: 11,
        fontWeight: 500,
        padding: "3px 9px",
        borderRadius: 10,
        backgroundColor: conf.bg,
        color: conf.fg,
      }}
    >
      {conf.icon}
      {quote.label}
    </span>
  );
}

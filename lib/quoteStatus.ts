/**
 * Label and sentence for a quote, taken from the persisted approval state.
 * Price and send, lists, detail, badges, and banners all use this helper.
 */

import { approvalFromRow, type ApprovalStatus } from "./approvalStatus";

export type QuoteStatusState = "unsaved" | ApprovalStatus;

export interface QuoteStatus {
  state: QuoteStatusState;
  /** Short label for pills, badges, and the Price and send status fact. */
  label: string;
  /** Sentence for banners and detail. An approved quote is not awaiting review. */
  copy: string;
}

const STATUSES: Record<QuoteStatusState, QuoteStatus> = {
  unsaved: {
    state: "unsaved",
    label: "Draft",
    copy: "This quote has not been saved.",
  },
  ready_for_approval: {
    state: "ready_for_approval",
    label: "Ready for approval",
    copy: "Awaiting review.",
  },
  sent_for_signature: {
    state: "sent_for_signature",
    label: "Sent for signature",
    copy: "Awaiting review.",
  },
  approved: {
    state: "approved",
    label: "Approved",
    copy: "This quote is approved.",
  },
  materials_sent: {
    state: "materials_sent",
    label: "Materials sent",
    copy: "Materials have been sent on this approved quote.",
  },
  returned: {
    state: "returned",
    label: "Returned",
    copy: "Returned. Create a new estimate against the original. This is internal to Vesh.",
  },
};

const KNOWN_ESTIMATE_STATUS = new Set(["draft", "sent", "viewed", "approved", "rejected", "lost"]);

export function quoteStatusFromRecord(
  row?: { approval_status?: string | null; status?: string | null } | null,
): QuoteStatus {
  if (!row) return STATUSES.unsaved;
  const approval = typeof row.approval_status === "string" ? row.approval_status.trim() : "";
  const status = typeof row.status === "string" ? row.status.trim() : "";
  if (!approval && !KNOWN_ESTIMATE_STATUS.has(status)) return STATUSES.unsaved;
  return STATUSES[approvalFromRow({ approval_status: approval || null, status: status || null })];
}

/** Banner headline. Approved quotes are not described as awaiting review. */
export function quoteStatusHeadline(status: QuoteStatus, reference: string, client: string): string {
  const ref = reference.trim() || "This quote";
  const who = client.trim() || "the client";
  if (status.state === "approved") return `${ref} is approved for ${who}.`;
  if (status.state === "materials_sent") return `${ref} is approved and materials have been sent for ${who}.`;
  if (status.state === "unsaved") return `${ref} is still a draft.`;
  if (status.state === "returned") return `Returned: create a new estimate against ${ref}.`;
  return `${ref} is awaiting review by ${who}.`;
}

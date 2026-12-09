/** Persisted on estimates.approval_status. The older status column stays within its check constraint. */
export const APPROVAL_STATUSES = [
  "ready_for_approval",
  "sent_for_signature",
  "approved",
  "materials_sent",
] as const;

export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_LABEL: Record<ApprovalStatus, string> = {
  ready_for_approval: "Ready for approval",
  sent_for_signature: "Sent for signature",
  approved: "Approved / signed",
  materials_sent: "Materials sent",
};

/** Values allowed by estimates.status. materials_sent stays approved there. */
export function estimateStatusFor(approval: ApprovalStatus): "draft" | "sent" | "approved" {
  if (approval === "sent_for_signature") return "sent";
  if (approval === "approved" || approval === "materials_sent") return "approved";
  return "draft";
}

/** Exact word on the price-and-send card. Approved quotes must not say Draft. */
export function quoteBoardStatus(status: ApprovalStatus | null | undefined, savedThisSession = false): string {
  if (status === "approved" || status === "materials_sent") return "Approved";
  if (status === "sent_for_signature") return "Sent for signature";
  if (status === "ready_for_approval" || savedThisSession) return "Ready for approval";
  return "Draft";
}

/** Approvals hero. An approved quote is not described as awaiting review. */
export function approvalHeadline(status: ApprovalStatus, reference: string, client: string): string {
  const who = client || "the client";
  if (status === "approved" || status === "materials_sent") return `${reference} is approved for ${who}`;
  if (status === "sent_for_signature") return `${reference} is with ${who} for signature`;
  return `${reference} awaiting review by ${who}`;
}

/** Index into the six approval steps. 6 means every step is complete. */
export function approvalStepIndex(status: ApprovalStatus): number {
  if (status === "approved" || status === "materials_sent") return 6;
  if (status === "sent_for_signature") return 2;
  return 1;
}

export function contractBanner(status: string | null | undefined): string {
  if (status === "approved" || status === "materials_sent") {
    return "Approved contract. Costs reduce what is left of that price.";
  }
  if (status === "sent_for_signature") {
    return "Sent for signature. The baseline is the price that was sent, not a new takeoff.";
  }
  return "Projected. This estimate is not approved yet, so the baseline is the latest quote, not a signed contract.";
}

export function approvalFromRow(row: { approval_status?: string | null; status?: string | null }): ApprovalStatus {
  if (row.approval_status && (APPROVAL_STATUSES as readonly string[]).includes(row.approval_status)) {
    return row.approval_status as ApprovalStatus;
  }
  if (row.status === "approved") return "approved";
  if (row.status === "sent" || row.status === "viewed") return "sent_for_signature";
  return "ready_for_approval";
}

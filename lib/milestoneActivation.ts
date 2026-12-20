/**
 * Manual milestone activation for approved jobs.
 *
 * A stage becomes Ready to Claim when its scheduled week arrives, or when
 * someone initiates it. Activation is stored on milestone_claims as status
 * "ready" so the existing claim table can record it without a schema change.
 */

import { claimedMilestone, type ReportClaimStatus } from "./reportMilestone";

export interface MilestoneClaimLike {
  milestone_id?: string;
  status?: string | null;
  inv_ref?: string | null;
  created_at?: string;
}

export interface ActivatableMilestone {
  id: string;
  label: string;
  retention?: boolean;
  status: ReportClaimStatus;
}

export type MilestoneAction =
  | { kind: "activate"; label: string }
  | { kind: "claim"; label: string }
  | { kind: "blocked"; reason: string }
  | { kind: "none" };

const STATUS_RANK: Record<string, number> = {
  ready: 1,
  draft: 2,
  "invoiced-draft": 2,
  invoiced: 3,
  received: 4,
  paid: 4,
};

function normalizedStatus(status?: string | null): string {
  return (status || "").toLowerCase().replace(/_/g, "-");
}

function claimRank(claim: MilestoneClaimLike): number {
  return STATUS_RANK[normalizedStatus(claim.status)] ?? 0;
}

/** Keep the furthest claim for each milestone when activation and submit both wrote a row. */
export function latestClaimsByMilestone<T extends MilestoneClaimLike>(claims: T[]): T[] {
  const best = new Map<string, T>();
  for (const claim of claims) {
    const id = claim.milestone_id;
    if (!id) continue;
    const previous = best.get(id);
    if (!previous || claimRank(claim) >= claimRank(previous)) best.set(id, claim);
  }
  return [...best.values()];
}

/** Draft, invoiced, and received claims. A ready row is activated, not claimed. */
export function claimIsSubmitted(status?: string | null): boolean {
  const stored = normalizedStatus(status);
  return stored === "draft" || stored === "invoiced-draft" || stored === "invoiced" || stored === "received" || stored === "paid";
}

export function activateMilestoneLabel(id: string, label: string): string {
  if (id === "deposit") return "Initiate deposit";
  return `Activate ${label}`;
}

export function milestoneAction(input: {
  approved: boolean;
  row: ActivatableMilestone;
  rows: ActivatableMilestone[];
}): MilestoneAction {
  const { approved, row, rows } = input;
  if (row.retention) return { kind: "none" };
  if (row.status === "ready") return { kind: "claim", label: "Submit claim" };
  if (row.status !== "pending") return { kind: "none" };

  if (!approved) {
    return { kind: "blocked", reason: "Approve this quote before initiating milestone progress." };
  }

  const previous = previousProgressMilestone(row.id, rows);
  if (previous && !claimedMilestone(previous.status)) {
    if (previous.status === "ready") {
      return { kind: "blocked", reason: `Submit the ${previous.label} claim before activating this stage.` };
    }
    return { kind: "blocked", reason: `Claim ${previous.label} before activating this stage.` };
  }

  return { kind: "activate", label: activateMilestoneLabel(row.id, row.label) };
}

export function nextMilestoneCta(input: {
  approved: boolean;
  rows: ActivatableMilestone[];
}): { row: ActivatableMilestone; action: MilestoneAction } | null {
  for (const row of input.rows) {
    const action = milestoneAction({ approved: input.approved, row, rows: input.rows });
    if (action.kind === "activate" || action.kind === "claim") return { row, action };
  }
  if (!input.approved) {
    const pending = input.rows.find(row => !row.retention && row.status === "pending");
    if (pending) {
      return {
        row: pending,
        action: { kind: "blocked", reason: "Approve this quote before initiating milestone progress." },
      };
    }
  }
  return null;
}

function previousProgressMilestone(id: string, rows: ActivatableMilestone[]): ActivatableMilestone | null {
  const progress = rows.filter(row => !row.retention);
  const index = progress.findIndex(row => row.id === id);
  if (index <= 0) return null;
  return progress[index - 1] ?? null;
}

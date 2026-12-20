import { describe, expect, it } from "vitest";
import {
  activateMilestoneLabel,
  claimIsSubmitted,
  latestClaimsByMilestone,
  milestoneAction,
  nextMilestoneCta,
} from "../lib/milestoneActivation";
import { reportClaimStatus } from "../lib/reportMilestone";

const pendingSchedule = [
  { id: "deposit", label: "Deposit on signing", status: "pending" as const },
  { id: "rough-in", label: "Rough-in complete", status: "pending" as const },
  { id: "first-fix", label: "First fix complete", status: "pending" as const },
  { id: "retention", label: "Retention holdback", retention: true, status: "pending" as const },
];

describe("milestone activation", () => {
  it("treats a stored ready claim as Ready to Claim", () => {
    expect(reportClaimStatus({ stored: "ready" })).toBe("ready");
    expect(reportClaimStatus({ stored: "ready", retention: true })).toBe("pending");
    expect(reportClaimStatus({ stored: "draft" })).toBe("invoiced-draft");
  });

  it("keeps the furthest claim when activation and submit both wrote a row", () => {
    const rows = latestClaimsByMilestone([
      { milestone_id: "deposit", status: "ready" },
      { milestone_id: "deposit", status: "draft", inv_ref: "INV-1" },
      { milestone_id: "rough-in", status: "ready" },
    ]);
    expect(rows).toEqual([
      { milestone_id: "deposit", status: "draft", inv_ref: "INV-1" },
      { milestone_id: "rough-in", status: "ready" },
    ]);
    expect(claimIsSubmitted("ready")).toBe(false);
    expect(claimIsSubmitted("draft")).toBe(true);
  });

  it("lets an approved job initiate the deposit, then later stages in order", () => {
    expect(activateMilestoneLabel("deposit", "Deposit on signing")).toBe("Initiate deposit");
    expect(milestoneAction({ approved: true, row: pendingSchedule[0], rows: pendingSchedule })).toEqual({
      kind: "activate",
      label: "Initiate deposit",
    });
    expect(milestoneAction({ approved: true, row: pendingSchedule[1], rows: pendingSchedule })).toEqual({
      kind: "blocked",
      reason: "Claim Deposit on signing before activating this stage.",
    });
    expect(nextMilestoneCta({ approved: true, rows: pendingSchedule })?.action).toEqual({
      kind: "activate",
      label: "Initiate deposit",
    });

    const depositReady = pendingSchedule.map(row => row.id === "deposit" ? { ...row, status: "ready" as const } : row);
    expect(milestoneAction({ approved: true, row: depositReady[0], rows: depositReady })).toEqual({
      kind: "claim",
      label: "Submit claim",
    });
    expect(milestoneAction({ approved: true, row: depositReady[1], rows: depositReady })).toEqual({
      kind: "blocked",
      reason: "Submit the Deposit on signing claim before activating this stage.",
    });

    const depositClaimed = pendingSchedule.map(row => row.id === "deposit" ? { ...row, status: "invoiced-draft" as const } : row);
    expect(milestoneAction({ approved: true, row: depositClaimed[1], rows: depositClaimed })).toEqual({
      kind: "activate",
      label: "Activate Rough-in complete",
    });
  });

  it("blocks activation until the quote is approved, and leaves retention held", () => {
    expect(milestoneAction({ approved: false, row: pendingSchedule[0], rows: pendingSchedule })).toEqual({
      kind: "blocked",
      reason: "Approve this quote before initiating milestone progress.",
    });
    expect(nextMilestoneCta({ approved: false, rows: pendingSchedule })?.action.kind).toBe("blocked");
    expect(milestoneAction({ approved: true, row: pendingSchedule[3], rows: pendingSchedule })).toEqual({ kind: "none" });
  });
});

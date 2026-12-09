import { describe, expect, it } from "vitest";
import { approvalHeadline, contractBanner, quoteBoardStatus } from "../lib/approvalStatus";

describe("approval copy", () => {
  it("does not call an approved quote a draft or awaiting review", () => {
    expect(quoteBoardStatus("approved")).toBe("Approved");
    expect(quoteBoardStatus("materials_sent")).toBe("Approved");
    expect(approvalHeadline("approved", "EST-2611-0003", "Mark Arnesen")).toBe("EST-2611-0003 is approved for Mark Arnesen");
    expect(approvalHeadline("approved", "EST-2611-0003", "Mark Arnesen").toLowerCase()).not.toContain("awaiting review");
    expect(contractBanner("approved")).toContain("Approved contract");
    expect(contractBanner("approved")).not.toContain("not approved yet");
  });

  it("keeps a draft quote as a draft until it is saved", () => {
    expect(quoteBoardStatus(null)).toBe("Draft");
    expect(quoteBoardStatus("ready_for_approval", true)).toBe("Ready for approval");
    expect(contractBanner("ready_for_approval")).toContain("not approved yet");
  });

  it("describes a sent quote as sent, not as a new takeoff", () => {
    expect(quoteBoardStatus("sent_for_signature")).toBe("Sent for signature");
    expect(contractBanner("sent_for_signature")).toContain("Sent for signature");
    expect(contractBanner("sent_for_signature")).not.toContain("not approved yet");
  });
});

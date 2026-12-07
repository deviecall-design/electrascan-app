import { describe, expect, it } from "vitest";
import { quoteStatusFromRecord, quoteStatusHeadline } from "../lib/quoteStatus";

describe("quote status from the saved approval", () => {
  it("calls an unsaved quote a draft", () => {
    const status = quoteStatusFromRecord(null);
    expect(status.state).toBe("unsaved");
    expect(status.label).toBe("Draft");
    expect(status.copy).toBe("This quote has not been saved.");
    expect(quoteStatusHeadline(status, "EST-DRAFT", "Vesh")).toBe("EST-DRAFT is still a draft.");
    expect(quoteStatusFromRecord({})).toEqual(status);
    expect(quoteStatusFromRecord({ status: "review" })).toEqual(status);
  });

  it("keeps a saved draft ready for approval and awaiting review", () => {
    const status = quoteStatusFromRecord({ status: "draft" });
    expect(status.state).toBe("ready_for_approval");
    expect(status.label).toBe("Ready for approval");
    expect(status.copy).toBe("Awaiting review.");
    expect(quoteStatusHeadline(status, "EST-1", "Ada")).toBe("EST-1 is awaiting review by Ada.");
    expect(quoteStatusFromRecord({ approval_status: "ready_for_approval", status: "draft" })).toEqual(status);
  });

  it("describes a quote sent for signature as awaiting review", () => {
    const status = quoteStatusFromRecord({ approval_status: "sent_for_signature", status: "sent" });
    expect(status.state).toBe("sent_for_signature");
    expect(status.label).toBe("Sent for signature");
    expect(status.copy).toBe("Awaiting review.");
    expect(quoteStatusHeadline(status, "EST-2", "Ada")).toMatch(/awaiting review/i);
    expect(quoteStatusFromRecord({ status: "viewed" }).state).toBe("sent_for_signature");
    expect(quoteStatusFromRecord({ status: "sent" }).label).toBe("Sent for signature");
  });

  it("labels an approved quote Approved and does not say it is awaiting review", () => {
    const status = quoteStatusFromRecord({ approval_status: "approved", status: "approved" });
    expect(status.state).toBe("approved");
    expect(status.label).toBe("Approved");
    expect(status.copy).toBe("This quote is approved.");
    const headline = quoteStatusHeadline(status, "EST-2611-0003", "Mark Arnesen");
    expect(headline).toBe("EST-2611-0003 is approved for Mark Arnesen.");
    expect(headline).not.toMatch(/awaiting review/i);
    expect(status.copy).not.toMatch(/awaiting review/i);
    expect(quoteStatusFromRecord({ status: "approved" }).label).toBe("Approved");
  });

  it("keeps materials sent distinct from a quote that is only approved", () => {
    const status = quoteStatusFromRecord({ approval_status: "materials_sent", status: "approved" });
    expect(status.state).toBe("materials_sent");
    expect(status.label).toBe("Materials sent");
    expect(status.copy).toBe("Materials have been sent on this approved quote.");
    const headline = quoteStatusHeadline(status, "EST-4", "Ada");
    expect(headline).toBe("EST-4 is approved and materials have been sent for Ada.");
    expect(headline).not.toMatch(/awaiting review/i);
  });
});

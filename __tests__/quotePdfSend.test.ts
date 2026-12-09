import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("DocuSign quote document", () => {
  it("sends the quote PDF instead of the placeholder", () => {
    const source = readFileSync(path.join(process.cwd(), "components/desktop/SignOrderStep.tsx"), "utf8");
    expect(source).not.toContain("PLACEHOLDER_PDF_BASE64");
    expect(source).toContain("estimatePdfBase64");
  });
});

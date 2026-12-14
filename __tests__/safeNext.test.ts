import { describe, expect, it } from "vitest";
import { safeNextPath } from "../lib/safeNext";

describe("safeNextPath", () => {
  it("keeps a same-origin path, query, and hash", () => {
    expect(safeNextPath("/jobs/harbour?tab=scope#lines")).toBe("/jobs/harbour?tab=scope#lines");
    expect(safeNextPath("/estimate")).toBe("/estimate");
  });

  it("rejects absolute, protocol-relative, and backslash redirects", () => {
    expect(safeNextPath("https://evil.example/jobs")).toBe("/dashboard");
    expect(safeNextPath("//evil.example/jobs")).toBe("/dashboard");
    expect(safeNextPath("/\\evil.example")).toBe("/dashboard");
    expect(safeNextPath("/%2F%2Fevil.example")).toBe("/dashboard");
    expect(safeNextPath("javascript:alert(1)")).toBe("/dashboard");
    expect(safeNextPath("https://electrascan.local.evil.example/jobs")).toBe("/dashboard");
  });

  it("does not send someone back to the login page", () => {
    expect(safeNextPath("/login")).toBe("/dashboard");
    expect(safeNextPath("/login?next=/jobs")).toBe("/dashboard");
    expect(safeNextPath(null)).toBe("/dashboard");
    expect(safeNextPath("")).toBe("/dashboard");
  });
});

import { describe, expect, it } from "vitest";
import { countNoun } from "../lib/countNoun";

describe("countNoun", () => {
  it("uses the singular for one and the plural otherwise", () => {
    expect(countNoun(1, "timestamped event")).toBe("1 timestamped event");
    expect(countNoun(0, "timestamped event")).toBe("0 timestamped events");
    expect(countNoun(2, "timestamped event")).toBe("2 timestamped events");
  });
});

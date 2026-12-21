import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("production HTML and opening copy", () => {
  it("loads Inter and JetBrains Mono without the stale AI Studio import map", () => {
    const html = readFileSync("index.html", "utf8");
    expect(html).toMatch(/family=Inter/);
    expect(html).toMatch(/JetBrains\+Mono/);
    expect(html).not.toMatch(/importmap/);
    expect(html).not.toMatch(/aistudiocdn/);
    expect(html).not.toMatch(/Poppins|Lora/);
  });

  it("opens ElectraScan rather than a hardcoded tenant name", () => {
    const app = readFileSync("DesktopApp.tsx", "utf8");
    expect(app).toMatch(/Opening ElectraScan…/);
    expect(app).not.toMatch(/Opening Vesh Electrical/);
  });
});

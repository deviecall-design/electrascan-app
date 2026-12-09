import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("../services/supabaseData", () => ({
  fetchRateLibrary: vi.fn().mockResolvedValue({ data: [] }),
  fetchMyMembership: vi.fn().mockResolvedValue({ data: null, error: { message: "Not signed in" } }),
}));

vi.mock("../utils/symbolMatchController", () => ({
  matchSymbols: vi.fn(),
}));

import TakeoffWorkspace from "../components/desktop/TakeoffWorkspace";
import type { StoredDetectedItem } from "../lib/scanRecord";

const item: StoredDetectedItem = {
  id: 1,
  symbol: "GPO",
  qty: 2,
  desc: "Double GPO",
  rateCode: "GPO-D",
  conf: 0.92,
  x: 10,
  y: 12,
  unitPrice: 120,
  status: "confirmed",
};

describe("Find all like this on a saved scan", () => {
  it("shows the control once the plan PDF is loaded", () => {
    render(
      <TakeoffWorkspace
        items={[item]}
        file={new File(["%PDF"], "level.pdf", { type: "application/pdf" })}
        fileName="level.pdf"
        planState="ready"
        marginPct={25}
        minVerifiedPct={null}
        onChange={() => undefined}
      />,
    );
    expect(screen.getByRole("button", { name: "Find all like this" })).toBeVisible();
  });

  it("asks for the plan again when the file was never stored", () => {
    render(
      <TakeoffWorkspace
        items={[item]}
        file={null}
        fileName="level.pdf"
        planState="missing"
        marginPct={25}
        minVerifiedPct={null}
        onChange={() => undefined}
      />,
    );
    expect(screen.queryByRole("button", { name: "Find all like this" })).toBeNull();
    expect(screen.getByLabelText("Re-upload the plan")).toBeVisible();
  });
});

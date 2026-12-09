import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import DesktopShell from "../components/desktop/DesktopShell";
import { setAssistantUiEnabledForTests } from "../lib/assistant/uiFlag";

vi.mock("../services/supabaseData", () => ({
  fetchScans: vi.fn().mockResolvedValue({ data: [], error: null }),
  fetchEstimates: vi.fn().mockResolvedValue({ data: [], error: null }),
}));

vi.mock("../services/supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  },
}));

function renderShell(path = "/dashboard") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<DesktopShell />}>
          <Route path="/dashboard" element={<div>Dashboard page</div>} />
          <Route path="/jobs/:jobKey/scope" element={<div>Scope page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("assistant panel flag", () => {
  afterEach(() => {
    setAssistantUiEnabledForTests(null);
  });

  it("hides Ask when the assistant is off", () => {
    setAssistantUiEnabledForTests(false);
    renderShell();
    expect(screen.queryByRole("button", { name: /^ask$/i })).not.toBeInTheDocument();
  });

  it("shows suggested questions for the current page when Ask is on", async () => {
    setAssistantUiEnabledForTests(true);
    const user = userEvent.setup();
    renderShell("/jobs/EST-DEMO-0001/scope");
    await user.click(screen.getByRole("button", { name: /^ask$/i }));
    expect(await screen.findByRole("dialog", { name: /ask electrascan/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /is the nbn lead-in in scope/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /what's the approved contract total/i })).toBeInTheDocument();
  });
});

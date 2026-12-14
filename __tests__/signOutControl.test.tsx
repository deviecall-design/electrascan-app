import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const signOut = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }));

vi.mock("../services/supabaseData", () => ({
  fetchScans: vi.fn().mockResolvedValue({ data: [], error: null }),
  fetchEstimates: vi.fn().mockResolvedValue({ data: [], error: null }),
}));

vi.mock("../services/supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { user: { id: "user-1", email: "harbour.demo@example.com", user_metadata: { full_name: "Harbour Demo" } } } },
      }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut,
    },
  },
}));

import DesktopShell from "../components/desktop/DesktopShell";

function Where() {
  const location = useLocation();
  return <p>Now at {location.pathname}</p>;
}

describe("sign out", () => {
  it("returns to the login page", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route element={<DesktopShell />}>
            <Route path="/dashboard" element={<p>Workspace</p>} />
          </Route>
          <Route path="/login" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(screen.getAllByRole("button", { name: "Sign out" })[0]);
    expect(signOut).toHaveBeenCalled();
    expect(await screen.findByText("Now at /login")).toBeInTheDocument();
  });
});

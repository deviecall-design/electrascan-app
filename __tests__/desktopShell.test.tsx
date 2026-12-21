import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import DesktopShell from "../components/desktop/DesktopShell";
import { fetchEstimates, fetchScans } from "../services/supabaseData";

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
          <Route path="/detection" element={<div>Scans page</div>} />
          <Route path="/detection/new" element={<div>New scan page</div>} />
          <Route path="/estimate" element={<div>Estimates page</div>} />
          <Route path="/pricing-schedule" element={<div>Rates page</div>} />
          <Route path="/approvals" element={<div>Approvals page</div>} />
          <Route path="/variation-report" element={<div>Variation page</div>} />
          <Route path="/projects" element={<div>Projects page</div>} />
          <Route path="/settings" element={<div>Settings page</div>} />
          <Route path="/jobs" element={<div>Jobs page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("DesktopShell V1 navy chrome", () => {
  beforeEach(() => {
    document.body.style.overflow = "";
    vi.mocked(fetchScans).mockReset();
    vi.mocked(fetchEstimates).mockReset();
    vi.mocked(fetchScans).mockResolvedValue({ data: [], error: null });
    vi.mocked(fetchEstimates).mockResolvedValue({ data: [], error: null });
  });

  it("uses V1 nav labels and tenant brand, without fake vision credits", () => {
    renderShell();
    expect(screen.getByText("ElectraScan")).toBeInTheDocument();
    expect(screen.getAllByText(/vesh/i).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /upload drawings/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /^estimate$/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /rate library/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /^projects$/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /^reports$/i }).length).toBeGreaterThan(0);
    expect(screen.queryByText("Vision credits")).not.toBeInTheDocument();
    expect(screen.queryByText(/847/)).not.toBeInTheDocument();
    expect(screen.queryByText(/aries online/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Damien C.")).not.toBeInTheDocument();
    expect(screen.queryByText("Admin")).not.toBeInTheDocument();
    expect(screen.queryByText(/groundplan/i)).not.toBeInTheDocument();
  });

  it("opens a real search palette from the header control", async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole("button", { name: /search jobs, estimates, and plans/i }));
    expect(screen.getByRole("dialog", { name: /search jobs, estimates, and pages/i })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /start a new scan/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/search jobs, estimates, plans/i)).toBeInTheDocument();
  });

  it("navigates from the palette to New scan", async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole("button", { name: /search jobs, estimates, and plans/i }));
    await user.click(await screen.findByRole("button", { name: /start a new scan/i }));
    expect(screen.getByText("New scan page")).toBeInTheDocument();
  });

  it("does not fetch scans or estimates until search opens", async () => {
    let resolveScans: (value: { data: never[]; error: null }) => void = () => undefined;
    let resolveEstimates: (value: { data: never[]; error: null }) => void = () => undefined;
    vi.mocked(fetchScans).mockReturnValue(new Promise(resolve => { resolveScans = resolve; }));
    vi.mocked(fetchEstimates).mockReturnValue(new Promise(resolve => { resolveEstimates = resolve; }));

    renderShell();
    expect(fetchScans).not.toHaveBeenCalled();
    expect(fetchEstimates).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(fetchScans).toHaveBeenCalledTimes(1);
    expect(fetchEstimates).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toMatch(/Loading jobs and estimates/);
    expect(screen.queryByRole("button", { name: /start a new scan/i })).not.toBeInTheDocument();

    resolveScans({ data: [], error: null });
    resolveEstimates({ data: [], error: null });
    expect(await screen.findByRole("button", { name: /start a new scan/i })).toBeInTheDocument();
  });

  it("closes the mobile menu from Escape, locks scroll, and returns focus", async () => {
    const user = userEvent.setup();
    const { unmount } = renderShell();
    const menu = screen.getByRole("button", { name: "Menu" });
    await user.click(menu);

    const dialog = screen.getByRole("dialog", { name: "Main menu" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(document.body.style.overflow).toBe("hidden");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Main menu" })).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");
    expect(menu).toHaveFocus();

    await user.click(menu);
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("");
  });

  it("offers a skip link and a Projects item in the mobile bottom nav", async () => {
    const user = userEvent.setup();
    renderShell("/jobs");

    const skip = screen.getByRole("link", { name: /skip to main content/i });
    expect(skip).toHaveAttribute("href", "#main-content");
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", "main-content");
    expect(main).toHaveAttribute("tabindex", "-1");
    await user.click(skip);
    expect(main).toHaveFocus();

    const primary = screen.getByRole("navigation", { name: "Primary" });
    const projects = within(primary).getByRole("link", { name: /^projects$/i });
    expect(projects).toHaveAttribute("href", "/jobs");
    expect(projects).toHaveAttribute("aria-current", "page");
    expect(projects.querySelector("svg")).toBeTruthy();
    expect(within(primary).getByRole("link", { name: /^estimates$/i }).querySelector("svg")).toBeTruthy();
    expect(within(primary).queryByRole("link", { name: /^jobs$/i })).not.toBeInTheDocument();
    expect(projects).toHaveStyle({ color: "#1f56e6", backgroundColor: "#eef4ff" });
  });

  it("keeps the bell honest — no unread badge, empty copy only", async () => {
    const user = userEvent.setup();
    renderShell();
    expect(screen.queryByTestId("notification-unread")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /notifications/i }));
    expect(screen.getByRole("dialog", { name: /notifications/i })).toBeInTheDocument();
    expect(screen.getByText(/you.re all caught up/i)).toBeInTheDocument();
  });

  it("routes New scan to the upload flow", async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole("button", { name: /new scan/i }));
    expect(screen.getByText("New scan page")).toBeInTheDocument();
  });
});

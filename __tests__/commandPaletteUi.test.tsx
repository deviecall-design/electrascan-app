import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import CommandPalette from "../components/desktop/CommandPalette";
import { STATIC_PALETTE_ITEMS } from "../lib/commandPalette";

function renderPalette(props: { items?: typeof STATIC_PALETTE_ITEMS; loading?: boolean }) {
  return render(
    <MemoryRouter>
      <CommandPalette open onClose={() => undefined} items={props.items ?? []} loading={props.loading} />
    </MemoryRouter>,
  );
}

describe("CommandPalette states", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows a loading state instead of results while data is in flight", () => {
    renderPalette({ items: STATIC_PALETTE_ITEMS, loading: true });
    expect(screen.getByRole("status").textContent).toMatch(/Loading jobs and estimates/);
    expect(screen.queryByRole("button", { name: /start a new scan/i })).not.toBeInTheDocument();
  });

  it("shows an empty state when nothing is loaded and when nothing matches", async () => {
    const user = userEvent.setup();
    renderPalette({ items: [] });
    expect(screen.getByRole("status").textContent).toMatch(/No jobs, estimates, or pages to show/);

    await user.type(screen.getByRole("textbox", { name: /search jobs, estimates, plans/i }), "zzzz-no-match");
    expect(screen.getByRole("status").textContent).toMatch(/No matching scans, estimates, or pages/);
  });

  it("scrolls the keyboard-selected row into view", () => {
    const scrollIntoView = vi.fn();
    const previous = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;

    renderPalette({ items: STATIC_PALETTE_ITEMS });
    fireEvent.keyDown(window, { key: "ArrowDown" });

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    HTMLElement.prototype.scrollIntoView = previous;
  });

  it("does not throw when scrollIntoView is missing, as in jsdom", () => {
    const previous = HTMLElement.prototype.scrollIntoView;
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: undefined,
    });

    renderPalette({ items: STATIC_PALETTE_ITEMS });
    expect(() => fireEvent.keyDown(window, { key: "ArrowDown" })).not.toThrow();
    HTMLElement.prototype.scrollIntoView = previous;
  });
});

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import QueryBanner from "../components/QueryBanner";

describe("QueryBanner", () => {
  it("announces loading with a status role and does not offer retry", () => {
    render(<QueryBanner loading error={false} noun="projects" onRetry={() => undefined} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Loading projects…");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("announces a failed list with an alert and a 44px retry control", async () => {
    const onRetry = vi.fn();
    render(<QueryBanner loading={false} error noun="projects" onRetry={onRetry} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Could not load projects.");
    expect(alert).toHaveTextContent("This is not sample data.");
    expect(alert).not.toHaveTextContent("empty list");
    const retry = screen.getByRole("button", { name: "Retry" });
    expect(retry).toHaveStyle({ minHeight: "44px" });
    await userEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("renders nothing once the list has loaded", () => {
    const { container } = render(<QueryBanner loading={false} error={false} noun="projects" />);
    expect(container).toBeEmptyDOMElement();
  });
});

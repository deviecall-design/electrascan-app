import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../contexts/AuthContext";
import RequireAuth from "../components/RequireAuth";
import LoginGate from "../components/LoginGate";
import { EXPIRED_RESET_LINK, resetAuthCallbackLatch } from "../lib/authCallback";

const getSession = vi.hoisted(() => vi.fn());
const updateUser = vi.hoisted(() => vi.fn());
const signOut = vi.hoisted(() => vi.fn());
const resetPasswordForEmail = vi.hoisted(() => vi.fn());
const onAuthStateChange = vi.hoisted(() => vi.fn());

let authListener: (event: string, session: unknown) => void = () => undefined;

vi.mock("../services/supabaseClient", () => ({
  supabaseConfigured: true,
  supabase: {
    auth: {
      getSession,
      onAuthStateChange: (callback: (event: string, session: unknown) => void) => onAuthStateChange(callback),
      signOut,
      updateUser,
      resetPasswordForEmail,
      signInWithPassword: vi.fn(),
    },
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
}));

vi.mock("../services/supabaseData", () => ({
  provisionWorkspace: vi.fn(),
}));

const activeSession = {
  access_token: "session-token",
  user: { id: "user-1", email: "vesh@example.com" },
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginGate />} />
          <Route element={<RequireAuth />}>
            <Route path="/" element={<p>Workspace</p>} />
            <Route path="/dashboard" element={<p>Workspace</p>} />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

function visit(path: string) {
  resetAuthCallbackLatch();
  window.history.replaceState(null, "", path);
  return renderAt(path);
}

beforeEach(() => {
  resetAuthCallbackLatch();
  window.history.replaceState(null, "", "/");
  authListener = () => undefined;
  getSession.mockReset();
  updateUser.mockReset();
  signOut.mockReset();
  resetPasswordForEmail.mockReset();
  onAuthStateChange.mockReset();
  getSession.mockResolvedValue({ data: { session: null } });
  updateUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  signOut.mockResolvedValue({ error: null });
  resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
  onAuthStateChange.mockImplementation((callback: (event: string, session: unknown) => void) => {
    authListener = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
});

describe("password recovery", () => {
  it("shows Set a new password from a recovery hash even when a session is active", async () => {
    getSession.mockResolvedValue({ data: { session: activeSession } });
    visit("/login#access_token=tok&refresh_token=tok&type=recovery");
    expect(await screen.findByRole("heading", { name: "Set a new password" })).toBeInTheDocument();
    expect(screen.getByLabelText("New password")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText("Confirm new password")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.queryByText("Workspace")).not.toBeInTheDocument();
  });

  it("shows Set a new password when a recovery code lands on the site root", async () => {
    getSession.mockResolvedValue({ data: { session: activeSession } });
    visit("/?mode=recovery&code=recovery-code");
    expect(await screen.findByRole("heading", { name: "Set a new password" })).toBeInTheDocument();
    expect(screen.queryByText("Workspace")).not.toBeInTheDocument();
  });

  it("shows Set a new password when PASSWORD_RECOVERY fires over an open workspace", async () => {
    getSession.mockResolvedValue({ data: { session: activeSession } });
    visit("/dashboard");
    expect(await screen.findByText("Workspace")).toBeInTheDocument();
    await act(async () => {
      authListener("PASSWORD_RECOVERY", activeSession);
    });
    expect(await screen.findByRole("heading", { name: "Set a new password" })).toBeInTheDocument();
    expect(screen.queryByText("Workspace")).not.toBeInTheDocument();
  });

  it("asks for a longer password before saving", async () => {
    const user = userEvent.setup();
    getSession.mockResolvedValue({ data: { session: activeSession } });
    visit("/login#type=recovery");
    await screen.findByLabelText("New password");
    await user.type(screen.getByLabelText("New password"), "short");
    await user.type(screen.getByLabelText("Confirm new password"), "short");
    await user.click(screen.getByRole("button", { name: "Save new password" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Use at least 8 characters.");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("asks for a matching confirmation before saving", async () => {
    const user = userEvent.setup();
    getSession.mockResolvedValue({ data: { session: activeSession } });
    visit("/login#type=recovery");
    await screen.findByLabelText("New password");
    await user.type(screen.getByLabelText("New password"), "longenough");
    await user.type(screen.getByLabelText("Confirm new password"), "different1");
    await user.click(screen.getByRole("button", { name: "Save new password" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Those passwords do not match.");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("saves the new password, clears recovery, and enters the workspace", async () => {
    const user = userEvent.setup();
    getSession.mockResolvedValue({ data: { session: activeSession } });
    visit("/login#access_token=tok&type=recovery");
    await screen.findByLabelText("New password");
    await user.type(screen.getByLabelText("New password"), "new-password");
    await user.type(screen.getByLabelText("Confirm new password"), "new-password");
    await user.click(screen.getByRole("button", { name: "Save new password" }));
    await waitFor(() => {
      expect(updateUser).toHaveBeenCalledWith({ password: "new-password" });
    });
    expect(await screen.findByText("Workspace")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Set a new password" })).not.toBeInTheDocument();
    expect(window.location.pathname).toBe("/login");
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("");
  });

  it("shows a friendly error and the reset form for an expired link", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    visit("/#error=access_denied&error_code=otp_expired");
    expect(await screen.findByRole("alert")).toHaveTextContent(EXPIRED_RESET_LINK);
    expect(screen.getByRole("heading", { name: "Reset your password" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send reset link" })).toBeInTheDocument();
    expect(screen.getByLabelText("New password").closest(".login-field")).toHaveAttribute("hidden");
    expect(screen.queryByText("Workspace")).not.toBeInTheDocument();
  });

  it("sends reset emails back to the login recovery url", async () => {
    const user = userEvent.setup();
    visit("/login");
    await user.click(await screen.findByRole("button", { name: "Forgot password?" }));
    await user.type(screen.getByLabelText("Email"), "vesh@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    await waitFor(() => {
      expect(resetPasswordForEmail).toHaveBeenCalledWith("vesh@example.com", {
        redirectTo: `${window.location.origin}/login?mode=recovery`,
      });
    });
  });

  it("cancels recovery by signing out and returning to sign in", async () => {
    const user = userEvent.setup();
    getSession.mockResolvedValue({ data: { session: activeSession } });
    visit("/login#type=recovery");
    await user.click(await screen.findByRole("button", { name: "Cancel and sign out" }));
    expect(signOut).toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByText("Workspace")).not.toBeInTheDocument();
    expect(window.location.hash).toBe("");
  });
});

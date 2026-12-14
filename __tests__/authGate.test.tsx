import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import RequireAuth from "../components/RequireAuth";
import { AuthProvider } from "../contexts/AuthContext";

const getSession = vi.hoisted(() => vi.fn());

vi.mock("../services/supabaseClient", () => ({
  supabaseConfigured: true,
  supabase: {
    auth: {
      getSession,
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn(),
    },
    rpc: vi.fn(),
  },
}));

vi.mock("../services/supabaseData", () => ({
  provisionWorkspace: vi.fn(),
  fetchEstimates: vi.fn(),
  fetchScans: vi.fn(),
}));

function LoginProbe() {
  const location = useLocation();
  return <p>Sign in form {location.pathname}{location.search}</p>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginProbe />} />
          <Route path="/supplier/:token" element={<p>Supplier pricing</p>} />
          <Route element={<RequireAuth />}>
            <Route path="/jobs" element={<p>Job names and contract figures</p>} />
            <Route path="/dashboard" element={<p>Dashboard figures</p>} />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  getSession.mockReset();
});

describe("signed-out redirect", () => {
  it("sends a protected page to login and keeps the path and query", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    renderAt("/jobs?filter=active");
    const login = await screen.findByText(/Sign in form/);
    expect(login).toHaveTextContent("Sign in form /login?next=%2Fjobs%3Ffilter%3Dactive");
    expect(screen.queryByText("Job names and contract figures")).not.toBeInTheDocument();
  });

  it("does not render protected figures while the session is still loading", () => {
    getSession.mockReturnValue(new Promise(() => undefined));
    renderAt("/dashboard");
    expect(screen.getByRole("status")).toHaveTextContent("Checking your session…");
    expect(screen.queryByText("Dashboard figures")).not.toBeInTheDocument();
  });

  it("renders the protected page once a session exists", async () => {
    getSession.mockResolvedValue({
      data: { session: { access_token: "session-token", user: { id: "user-1" } } },
    });
    renderAt("/jobs");
    expect(await screen.findByText("Job names and contract figures")).toBeInTheDocument();
    expect(screen.queryByText(/Sign in form/)).not.toBeInTheDocument();
  });

  it("leaves the supplier link outside the gate", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    renderAt("/supplier/abc123");
    expect(await screen.findByText("Supplier pricing")).toBeInTheDocument();
    expect(screen.queryByText(/Sign in form/)).not.toBeInTheDocument();
  });
});

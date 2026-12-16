import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../services/supabaseClient";
import { authErrorCopy } from "../lib/authError";
import { safeNextPath } from "../lib/safeNext";
import ElectraScanMark from "./desktop/ElectraScanMark";
import { C, FONT } from "./desktop/tokens";

type Mode = "signin" | "reset" | "recovery";

function cleanAuthUrl(path: "/login" | "/") {
  window.history.replaceState(null, "", path);
}

export default function LoginScreen() {
  const {
    signIn,
    signOut,
    passwordRecovery,
    recoveryError,
    clearPasswordRecovery,
    clearRecoveryError,
  } = useAuth();
  const [params] = useSearchParams();
  const returning = safeNextPath(params.get("next"), "") !== "";
  const [mode, setMode] = useState<Mode>(
    passwordRecovery ? "recovery" : recoveryError ? "reset" : "signin",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(passwordRecovery ? null : recoveryError);
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    if (passwordRecovery) {
      setMode("recovery");
      setError(null);
      setResetSent(false);
      return;
    }
    if (recoveryError) {
      setMode("reset");
      setError(recoveryError);
      setResetSent(false);
      return;
    }
    setMode(current => (current === "recovery" ? "signin" : current));
  }, [passwordRecovery, recoveryError]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setResetSent(false);
    setLoading(false);
    if (next === "signin") clearRecoveryError();
  };

  const handleSignIn = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { error: signInError } = await signIn(email, password);
      if (signInError) {
        setError(authErrorCopy(signInError));
        setLoading(false);
      }
    } catch (err) {
      setError(authErrorCopy(err instanceof Error ? err.message : "failed to fetch"));
      setLoading(false);
    }
  };

  const handleReset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email) {
      setError("Enter your email address.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/login?mode=recovery`,
      });
      setLoading(false);
      if (resetError) setError(authErrorCopy(resetError.message));
      else {
        clearRecoveryError();
        setResetSent(true);
      }
    } catch (err) {
      setLoading(false);
      setError(authErrorCopy(err instanceof Error ? err.message : "failed to fetch"));
    }
  };

  const handleRecovery = async (event: React.FormEvent) => {
    event.preventDefault();
    if (newPassword.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Those passwords do not match.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) {
        setLoading(false);
        setError(authErrorCopy(updateError.message));
        return;
      }
      cleanAuthUrl(window.location.pathname === "/login" ? "/login" : "/");
      clearPasswordRecovery();
      setLoading(false);
    } catch (err) {
      setLoading(false);
      setError(authErrorCopy(err instanceof Error ? err.message : "failed to fetch"));
    }
  };

  const handleCancelRecovery = async () => {
    cleanAuthUrl("/login");
    clearPasswordRecovery();
    switchMode("signin");
    try {
      await signOut();
    } catch (err) {
      setError(authErrorCopy(err instanceof Error ? err.message : "failed to fetch"));
    }
  };

  const submitLabel = loading
    ? (mode === "signin" ? "Signing in…" : mode === "recovery" ? "Saving…" : "Sending…")
    : (mode === "signin" ? "Sign in" : mode === "recovery" ? "Save new password" : "Send reset link");

  const heading = mode === "signin"
    ? "Sign in"
    : mode === "recovery"
      ? "Set a new password"
      : "Reset your password";

  const lead = mode === "signin"
    ? "Use the email and password for your ElectraScan workspace."
    : mode === "recovery"
      ? "Choose a new password for your ElectraScan workspace. Use at least 8 characters."
      : "We will email you a link to choose a new password.";

  const onSubmit = mode === "signin" ? handleSignIn : mode === "recovery" ? handleRecovery : handleReset;

  return (
    <div className="login-page">
      <style>{LOGIN_CSS}</style>
      <section className="login-brand" aria-label="ElectraScan">
        <ElectraScanMark size={40} onDark />
        <h1>Estimates, jobs, and claims stay in the workspace.</h1>
        <p>Sign in to open the page you asked for. Prices and job names are not shown until then.</p>
      </section>

      <main className="login-main">
        <form className="login-card" onSubmit={onSubmit} noValidate={false}>
          <h2>{heading}</h2>
          <p className="login-lead">{lead}</p>
          {returning && mode === "signin" && (
            <p className="login-return" role="status">Sign in to continue to the page you asked for.</p>
          )}

          <div className="login-field" hidden={mode === "recovery"}>
            <div className="login-label-row">
              <label htmlFor="sign-in-email">Email</label>
              {mode === "reset" && (
                <button type="button" className="login-text" onClick={() => switchMode("signin")}>
                  Back to sign in
                </button>
              )}
            </div>
            <input
              id="sign-in-email"
              className="login-input"
              type="email"
              name="email"
              autoComplete="email"
              autoFocus={mode !== "recovery"}
              inputMode="email"
              value={email}
              onChange={event => setEmail(event.target.value)}
              aria-invalid={error && mode !== "recovery" ? true : undefined}
              aria-describedby="sign-in-notice"
              required={mode !== "recovery"}
              tabIndex={mode === "recovery" ? -1 : 0}
            />
          </div>

          <div className="login-field" hidden={mode !== "signin"}>
            <div className="login-label-row">
              <label htmlFor="sign-in-password">Password</label>
              <button type="button" className="login-text" onClick={() => switchMode("reset")}>
                Forgot password?
              </button>
            </div>
            <input
              id="sign-in-password"
              className="login-input"
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              aria-invalid={error && mode === "signin" ? true : undefined}
              aria-describedby="sign-in-notice"
              required={mode === "signin"}
              tabIndex={mode === "signin" ? 0 : -1}
            />
          </div>

          <div className="login-field" hidden={mode !== "recovery"}>
            <div className="login-label-row">
              <label htmlFor="new-password">New password</label>
              <button type="button" className="login-text" onClick={handleCancelRecovery}>
                Cancel and sign out
              </button>
            </div>
            <input
              id="new-password"
              className="login-input"
              type="password"
              name="new-password"
              autoComplete="new-password"
              autoFocus={mode === "recovery"}
              value={newPassword}
              onChange={event => setNewPassword(event.target.value)}
              aria-invalid={error && mode === "recovery" ? true : undefined}
              aria-describedby="sign-in-notice"
              required={mode === "recovery"}
              tabIndex={mode === "recovery" ? 0 : -1}
            />
          </div>

          <div className="login-field" hidden={mode !== "recovery"}>
            <div className="login-label-row">
              <label htmlFor="confirm-new-password">Confirm new password</label>
            </div>
            <input
              id="confirm-new-password"
              className="login-input"
              type="password"
              name="confirm-new-password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={event => setConfirmPassword(event.target.value)}
              aria-invalid={error && mode === "recovery" ? true : undefined}
              aria-describedby="sign-in-notice"
              required={mode === "recovery"}
              tabIndex={mode === "recovery" ? 0 : -1}
            />
          </div>

          <div id="sign-in-notice" className="login-notice" aria-live="assertive">
            {error && <p role="alert">{error}</p>}
            {!error && resetSent && (
              <p role="status">Reset link sent to {email}. Check your inbox and follow the link.</p>
            )}
          </div>

          {!resetSent && (
            <button className="login-submit" type="submit" disabled={loading} aria-busy={loading}>
              {submitLabel}
            </button>
          )}
        </form>
      </main>
    </div>
  );
}

const LOGIN_CSS = `
.login-page {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: ${C.bg};
  color: ${C.text};
  font-family: ${FONT.body};
}
.login-brand {
  background: ${C.sidebar};
  color: #fff;
  padding: 16px 20px 18px;
}
.login-brand h1 {
  margin: 12px 0 6px;
  font-family: ${FONT.heading};
  font-size: 22px;
  line-height: 1.2;
  font-weight: 700;
  max-width: 22ch;
}
.login-brand p {
  margin: 0;
  max-width: 36ch;
  color: #cbd5e1;
  font-size: 15px;
  line-height: 1.5;
}
.login-main {
  flex: 1;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 12px 16px 20px;
}
.login-card {
  width: 100%;
  max-width: 420px;
  background: ${C.bgCard};
  border: 1px solid ${C.border};
  border-radius: 16px;
  padding: 16px 16px 14px;
  box-sizing: border-box;
}
.login-card h2 {
  margin: 0;
  font-family: ${FONT.heading};
  font-size: 22px;
  font-weight: 700;
}
.login-lead, .login-return {
  margin: 8px 0 0;
  color: ${C.textMuted};
  font-size: 14px;
  line-height: 1.45;
}
.login-return { color: ${C.text}; }
.login-field { margin-top: 16px; }
.login-field[hidden] { display: none; }
.login-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  min-height: 32px;
  margin-bottom: 6px;
}
.login-field label {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: ${C.text};
}
.login-input {
  width: 100%;
  box-sizing: border-box;
  min-height: 48px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid ${C.border};
  background: #fff;
  color: ${C.text};
  font: 16px/1.3 ${FONT.body};
}
.login-input:focus {
  outline: 2px solid ${C.blue};
  outline-offset: 2px;
  border-color: ${C.blue};
}
.login-notice {
  min-height: 40px;
  margin-top: 12px;
  display: flex;
  align-items: center;
}
.login-notice p {
  margin: 0;
  width: 100%;
  box-sizing: border-box;
  padding: 8px 12px;
  border-radius: 10px;
  font-size: 14px;
  line-height: 1.35;
}
.login-notice [role="alert"] {
  background: ${C.redSoft};
  color: #9f1239;
  border: 1px solid #fecdd3;
}
.login-notice [role="status"] {
  background: ${C.greenSoft};
  color: #065f46;
  border: 1px solid #a7f3d0;
}
.login-text {
  min-height: 44px;
  margin: -6px 0;
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: ${C.blue};
  font: 600 14px/1 ${FONT.heading};
  cursor: pointer;
  flex-shrink: 0;
}
.login-text:focus-visible, .login-submit:focus-visible {
  outline: 2px solid ${C.blue};
  outline-offset: 2px;
}
.login-submit {
  width: 100%;
  min-height: 48px;
  margin-top: 4px;
  border: 0;
  border-radius: 12px;
  background: ${C.blue};
  color: #fff;
  font: 700 16px/1 ${FONT.heading};
  cursor: pointer;
}
.login-submit:disabled {
  cursor: progress;
  opacity: 0.72;
}
@media (min-width: 960px) {
  .login-page { flex-direction: row; min-height: 100vh; }
  .login-brand {
    width: 440px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 48px;
  }
  .login-brand h1 { margin: 28px 0 8px; font-size: 36px; max-width: 16ch; }
  .login-main { align-items: center; padding: 48px; }
  .login-card { padding: 28px 28px 24px; }
}
`;

import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '../services/supabaseClient';
import { provisionWorkspace } from '../services/supabaseData';
import { authIsDisabled } from '../lib/authMode';
import { clearTenantIdCache } from '../lib/tenants';
import {
  clearLatchedRecovery,
  clearLatchedRecoveryError,
  latchPasswordRecovery,
  readAuthCallback,
} from '../lib/authCallback';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  loading: boolean;
  passwordRecovery: boolean;
  recoveryError: string | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  clearPasswordRecovery: () => void;
  clearRecoveryError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  // Read the URL during the first render, before the auth client strips the hash.
  const [passwordRecovery, setPasswordRecovery] = useState(() => readAuthCallback().recovery);
  const [recoveryError, setRecoveryError] = useState(() => readAuthCallback().error);

  useEffect(() => {
    let cancelled = false;
    // getSession used to hang on navigator.locks and leave the app on a
    // loading shell. The client bypasses that lock; this timeout is the
    // backstop so a dead auth call still reveals the sign-in screen.
    const timeout = window.setTimeout(() => {
      if (!cancelled) setLoading(false);
    }, 8000);

    const apply = (session: Session | null) => {
      setSession(session);
      setLoading(false);
      if (!session) {
        clearTenantIdCache();
        return;
      }
      // The beta data path still uses the service role. Workspace provisioning
      // stays on the signed-in Supabase path only.
      if (authIsDisabled()) return;
      void Promise.resolve(supabase.rpc("claim_workspace_invite")).finally(() => {
        void provisionWorkspace();
      });
    };

    let settled = false;
    supabase.auth.getSession()
      .then(({ data }) => {
        if (cancelled) return;
        settled = true;
        apply(data.session);
      })
      .catch(() => {
        if (!cancelled) {
          settled = true;
          setSession(null);
          setLoading(false);
        }
      })
      .finally(() => {
        window.clearTimeout(timeout);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (cancelled) return;
      if (event === "PASSWORD_RECOVERY") {
        latchPasswordRecovery();
        setPasswordRecovery(true);
        setRecoveryError(null);
      }
      // Ignore an empty event that arrives before getSession, so a saved
      // session does not flash the login page.
      if (!settled && !nextSession) return;
      settled = true;
      apply(nextSession);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      subscription.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string): Promise<{ error: string | null }> => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? error.message : null };
  };

  const clearPasswordRecovery = () => {
    clearLatchedRecovery();
    setPasswordRecovery(false);
  };

  const clearRecoveryError = () => {
    clearLatchedRecoveryError();
    setRecoveryError(null);
  };

  const signOut = async () => {
    clearTenantIdCache();
    setSession(null);
    clearPasswordRecovery();
    clearRecoveryError();
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{
      session,
      user: session?.user ?? null,
      loading,
      passwordRecovery,
      recoveryError,
      signIn,
      signOut,
      clearPasswordRecovery,
      clearRecoveryError,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};

/**
 * Auth state machine for the app:
 * booting → (anon | pendingMfa | notStudent | authed | bootError).
 * Bootstraps the stored session cookie via GET /auth/me and implements the
 * 401 UNAUTHENTICATED self-heal path (drop cookie → back to login). Sessions
 * whose roles lack STUDENT land in `notStudent` and never keep staff/parent
 * sessions inside the student app.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, onSessionExpired } from './api-client';
import { cancelMfa, fetchProfile, isStudentProfile, login, logout, submitMfa } from './auth';
import { getSessionCookieAsync, clearSessionCookie } from './session-store';
import type { FayaProfile } from './types';

export type AuthStatus = 'booting' | 'bootError' | 'anon' | 'pendingMfa' | 'notStudent' | 'authed';

export type AuthContextValue = {
  status: AuthStatus;
  profile: FayaProfile | null;
  bootstrapError: ApiError | null;
  retryBootstrap: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  verifyMfa: (code: string) => Promise<void>;
  cancelMfa: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('booting');
  const [profile, setProfile] = useState<FayaProfile | null>(null);
  const [bootstrapError, setBootstrapError] = useState<ApiError | null>(null);
  const bootstrapped = useRef(false);

  const adoptSession = useCallback(async () => {
    try {
      const nextProfile = await fetchProfile();
      setProfile(nextProfile);
      setStatus(isStudentProfile(nextProfile) ? 'authed' : 'notStudent');
    } catch (error) {
      if (error instanceof ApiError && error.isAuthFailure()) {
        // Dead session: drop the cookie and restart from the login screen.
        await clearSessionCookie();
        setProfile(null);
        setStatus('anon');
        return;
      }
      setBootstrapError(error instanceof ApiError ? error : new ApiError('UNKNOWN', 'Unexpected error', 0));
      setStatus('bootError');
    }
  }, []);

  const bootstrap = useCallback(async () => {
    setBootstrapError(null);
    setStatus('booting');
    const cookie = await getSessionCookieAsync();
    if (!cookie) {
      setProfile(null);
      setStatus('anon');
      return;
    }
    await adoptSession();
  }, [adoptSession]);

  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    void bootstrap();
  }, [bootstrap]);

  // Self-heal: any 401 UNAUTHENTICATED on a request that carried the stored
  // session cookie drops the UI back to the login screen. The api client
  // already cleared the cookie (and dedupes rapid signals), so this never
  // loops: after the drop, requests carry no cookie and cannot re-trigger it.
  useEffect(() => onSessionExpired(() => {
    setProfile(null);
    setStatus('anon');
  }), []);

  const retryBootstrap = useCallback(() => {
    void bootstrap();
  }, [bootstrap]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const result = await login(email, password); // throws ApiError for the UI
      if (result.mfaRequired) {
        setStatus('pendingMfa');
        return;
      }
      await adoptSession();
    },
    [adoptSession],
  );

  const verifyMfa = useCallback(
    async (code: string) => {
      await submitMfa(code); // throws ApiError for the UI
      await adoptSession();
    },
    [adoptSession],
  );

  const cancelMfaFlow = useCallback(async () => {
    await cancelMfa();
    setProfile(null);
    setStatus('anon');
  }, []);

  const signOut = useCallback(async () => {
    await logout(); // clears stored cookies even when the API call fails
    setProfile(null);
    setStatus('anon');
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      profile,
      bootstrapError,
      retryBootstrap,
      signIn,
      verifyMfa,
      cancelMfa: cancelMfaFlow,
      signOut,
    }),
    [status, profile, bootstrapError, retryBootstrap, signIn, verifyMfa, cancelMfaFlow, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

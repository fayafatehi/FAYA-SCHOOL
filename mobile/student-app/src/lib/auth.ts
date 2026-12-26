/**
 * Auth flow against /api/v1/auth/* with SecureStore-backed cookie persistence.
 * The cookie VALUE (not the JSON body) is the session credential, per the
 * locked mobile contract: capture from Set-Cookie, attach on every request.
 */
import { apiFetch, requestEnvelope, ApiError } from './api-client';
import { extractSetCookie, parseCookieValue } from './cookie';
import { normalizeProfile } from './normalize';
import {
  clearMfaCookie,
  clearSessionCookie,
  getMfaCookieAsync,
  getSessionCookieAsync,
  setMfaCookie,
  setSessionCookie,
} from './session-store';
import type { FayaProfile } from './types';

export type LoginResult = { mfaRequired: boolean };

type LoginPayload = { mfaRequired?: boolean; roles?: unknown };

/** POST /api/v1/auth/login — stores faya_session, or faya_mfa when MFA is on. */
export async function login(email: string, password: string): Promise<LoginResult> {
  const { data, response } = await requestEnvelope<LoginPayload>('/api/v1/auth/login', {
    method: 'POST',
    auth: false,
    body: { email, password },
  });
  const setCookies = extractSetCookie(response);

  if (data?.mfaRequired === true) {
    const mfa = parseCookieValue(setCookies, 'faya_mfa');
    if (!mfa) {
      throw new ApiError('MFA_EXPIRED', 'The server did not return a verification cookie', 200);
    }
    await setMfaCookie(mfa);
    return { mfaRequired: true };
  }

  const session = parseCookieValue(setCookies, 'faya_session');
  if (!session) {
    throw new ApiError('NO_SESSION', 'The server did not return a session cookie', 200);
  }
  await setSessionCookie(session);
  return { mfaRequired: false };
}

/** POST /api/v1/auth/mfa with the stored faya_mfa cookie; swaps it for a session. */
export async function submitMfa(code: string): Promise<void> {
  const mfa = await getMfaCookieAsync();
  if (!mfa) {
    throw new ApiError('MFA_EXPIRED', 'Verification session expired — sign in again', 401);
  }
  const { response } = await requestEnvelope<unknown>('/api/v1/auth/mfa', {
    method: 'POST',
    auth: false,
    headers: { Cookie: `faya_mfa=${mfa}` },
    body: { code },
  });
  const session = parseCookieValue(extractSetCookie(response), 'faya_session');
  if (!session) {
    throw new ApiError('NO_SESSION', 'Verification succeeded but no session was issued', 200);
  }
  await setSessionCookie(session);
  await clearMfaCookie();
}

/** Abandon the MFA branch and return to the plain login screen. */
export async function cancelMfa(): Promise<void> {
  await clearMfaCookie();
}

/** POST /api/v1/auth/logout, then always drop the stored cookies. */
export async function logout(): Promise<void> {
  try {
    await apiFetch<unknown>('/api/v1/auth/logout', { method: 'POST' });
  } catch {
    // Network/envelope failures must never trap the user in a signed-in UI.
  } finally {
    await clearSessionCookie();
    await clearMfaCookie();
  }
}

/** GET /api/v1/auth/me — shape-inspected at runtime (flat user object today). */
export async function fetchProfile(): Promise<FayaProfile> {
  return normalizeProfile(await apiFetch<unknown>('/api/v1/auth/me'));
}

export function isStudentProfile(profile: FayaProfile | null): boolean {
  return profile?.roles.includes('STUDENT') ?? false;
}

/** Convenience alias required by the app architecture spec. */
export function getSessionCookie(): Promise<string | null> {
  return getSessionCookieAsync();
}

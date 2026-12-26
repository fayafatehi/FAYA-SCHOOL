/**
 * Session cookie persistence on top of expo-secure-store.
 * Keys: faya.session (JWT session value) and faya.mfa (pre-MFA token value).
 * A small in-memory cache keeps request paths free of keychain round-trips.
 */
import * as SecureStore from 'expo-secure-store';

export const SESSION_STORAGE_KEY = 'faya.session';
export const MFA_STORAGE_KEY = 'faya.mfa';

let sessionCache: string | null | undefined;
let mfaCache: string | null | undefined;

export async function setSessionCookie(value: string): Promise<void> {
  sessionCache = value;
  await SecureStore.setItemAsync(SESSION_STORAGE_KEY, value);
}

export async function getSessionCookieAsync(): Promise<string | null> {
  if (sessionCache !== undefined) return sessionCache;
  try {
    const value = await SecureStore.getItemAsync(SESSION_STORAGE_KEY);
    sessionCache = typeof value === 'string' && value.length > 0 ? value : null;
  } catch {
    sessionCache = null;
  }
  return sessionCache;
}

export async function clearSessionCookie(): Promise<void> {
  sessionCache = null;
  try {
    await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY);
  } catch {
    // already absent
  }
}

export async function setMfaCookie(value: string): Promise<void> {
  mfaCache = value;
  await SecureStore.setItemAsync(MFA_STORAGE_KEY, value);
}

export async function getMfaCookieAsync(): Promise<string | null> {
  if (mfaCache !== undefined) return mfaCache;
  try {
    const value = await SecureStore.getItemAsync(MFA_STORAGE_KEY);
    mfaCache = typeof value === 'string' && value.length > 0 ? value : null;
  } catch {
    mfaCache = null;
  }
  return mfaCache;
}

export async function clearMfaCookie(): Promise<void> {
  mfaCache = null;
  try {
    await SecureStore.deleteItemAsync(MFA_STORAGE_KEY);
  } catch {
    // already absent
  }
}

export async function clearAllCookies(): Promise<void> {
  await Promise.all([clearSessionCookie(), clearMfaCookie()]);
}

/** Synchronous view of the cached session value (null until loaded once). */
export function peekSessionCookie(): string | null {
  return sessionCache ?? null;
}

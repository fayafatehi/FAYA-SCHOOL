/**
 * Session store round-trip with a mocked expo-secure-store (in-memory map).
 * Covers key names, cache behavior, and clearing semantics.
 */
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    __store: store,
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
    }),
  };
});

import * as SecureStore from 'expo-secure-store';
import {
  MFA_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  clearAllCookies,
  clearMfaCookie,
  clearSessionCookie,
  getMfaCookieAsync,
  getSessionCookieAsync,
  setMfaCookie,
  setSessionCookie,
} from '@/lib/session-store';

const setItemAsync = SecureStore.setItemAsync as unknown as jest.Mock;
const getItemAsync = SecureStore.getItemAsync as unknown as jest.Mock;
const deleteItemAsync = SecureStore.deleteItemAsync as unknown as jest.Mock;

/** Fresh module registry per test so the in-memory cache starts cold. */
function freshModule() {
  jest.resetModules();
  const secure = require('expo-secure-store');
  const mod = require('@/lib/session-store');
  return { secure, mod };
}

describe('session-store', () => {
  it('persists the session value under the faya.session key and reads it back', async () => {
    const { secure, mod } = freshModule();
    await mod.setSessionCookie('sess-value-1');
    expect(secure.setItemAsync).toHaveBeenCalledWith(SESSION_STORAGE_KEY, 'sess-value-1');
    expect(await mod.getSessionCookieAsync()).toBe('sess-value-1');
  });

  it('serves the session from the in-memory cache without re-reading SecureStore', async () => {
    const { secure, mod } = freshModule();
    await mod.setSessionCookie('cached-token');
    secure.getItemAsync.mockClear();
    expect(await mod.getSessionCookieAsync()).toBe('cached-token');
    expect(secure.getItemAsync).not.toHaveBeenCalled();
  });

  it('loads the persisted session on first access (cold start path)', async () => {
    const { secure, mod } = freshModule();
    await secure.setItemAsync(SESSION_STORAGE_KEY, 'persisted-token');
    expect(await mod.getSessionCookieAsync()).toBe('persisted-token');
    expect(secure.getItemAsync).toHaveBeenCalledWith(SESSION_STORAGE_KEY);
  });

  it('clearing the session removes the value and returns null afterwards', async () => {
    const { secure, mod } = freshModule();
    await mod.setSessionCookie('to-be-cleared');
    await mod.clearSessionCookie();
    expect(secure.deleteItemAsync).toHaveBeenCalledWith(SESSION_STORAGE_KEY);
    expect(await mod.getSessionCookieAsync()).toBeNull();
  });

  it('keeps the MFA cookie separate under the faya.mfa key', async () => {
    const { secure, mod } = freshModule();
    await mod.setSessionCookie('sess-2');
    await mod.setMfaCookie('mfa-2');
    expect(secure.setItemAsync).toHaveBeenCalledWith(MFA_STORAGE_KEY, 'mfa-2');
    expect(await mod.getMfaCookieAsync()).toBe('mfa-2');
    expect(await mod.getSessionCookieAsync()).toBe('sess-2');
    await mod.clearMfaCookie();
    expect(await mod.getMfaCookieAsync()).toBeNull();
    expect(await mod.getSessionCookieAsync()).toBe('sess-2');
  });

  it('clearAllCookies drops both values', async () => {
    const { mod } = freshModule();
    await mod.setSessionCookie('sess-3');
    await mod.setMfaCookie('mfa-3');
    await mod.clearAllCookies();
    expect(await mod.getSessionCookieAsync()).toBeNull();
    expect(await mod.getMfaCookieAsync()).toBeNull();
  });

  it('treats SecureStore read failures as "no session" instead of throwing', async () => {
    const { mod, secure } = freshModule();
    secure.getItemAsync.mockImplementationOnce(async () => {
      throw new Error('keychain unavailable');
    });
    expect(await mod.getSessionCookieAsync()).toBeNull();
    expect(deleteItemAsync).not.toHaveBeenCalled();
  });

  it('exports the contract key names', () => {
    expect(SESSION_STORAGE_KEY).toBe('faya.session');
    expect(MFA_STORAGE_KEY).toBe('faya.mfa');
  });
});

// Touch the top-level mock so jest registers it before the first require.
void setItemAsync;
void getItemAsync;

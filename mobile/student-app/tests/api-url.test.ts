/**
 * M4: release builds must never talk to http://localhost:3000.
 *
 * Fails on the old code: there was no resolveApiBaseUrl guard — getApiBaseUrl
 * silently fell back to http://localhost:3000 (or accepted any http:// URL)
 * in release builds too.
 */
jest.mock('@/lib/session-store', () => ({
  getSessionCookieAsync: jest.fn(async () => 'stored-session-token'),
  setSessionCookie: jest.fn(),
  clearSessionCookie: jest.fn(),
  setMfaCookie: jest.fn(),
  getMfaCookieAsync: jest.fn(async () => null),
  clearMfaCookie: jest.fn(),
  clearAllCookies: jest.fn(),
  peekSessionCookie: jest.fn(() => 'stored-session-token'),
}));

import { DEFAULT_API_URL, resolveApiBaseUrl } from '@/lib/api-client';

describe('release API URL guard', () => {
  it('stops a release build when EXPO_PUBLIC_API_URL is missing', () => {
    expect(() => resolveApiBaseUrl(undefined, false)).toThrow(/EXPO_PUBLIC_API_URL/);
    expect(() => resolveApiBaseUrl('   ', false)).toThrow(/EXPO_PUBLIC_API_URL/);
  });

  it('stops a release build on a non-https URL', () => {
    expect(() => resolveApiBaseUrl('http://localhost:3000', false)).toThrow(/https/);
    expect(() => resolveApiBaseUrl('http://school.example.com', false)).toThrow(/https/);
  });

  it('keeps the localhost default and plain http in development', () => {
    expect(resolveApiBaseUrl(undefined, true)).toBe(DEFAULT_API_URL);
    expect(resolveApiBaseUrl('http://10.0.2.2:3000/', true)).toBe('http://10.0.2.2:3000');
  });

  it('accepts https URLs in release and trims trailing slashes', () => {
    expect(resolveApiBaseUrl('https://school.example.com/', false)).toBe('https://school.example.com');
  });
});

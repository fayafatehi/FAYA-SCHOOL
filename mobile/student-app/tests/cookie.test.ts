/** Set-Cookie capture/parse contract tests (getSetCookie vs get('set-cookie')). */
import { cookieFromHeader, extractSetCookie, parseCookieValue } from '@/lib/cookie';

describe('extractSetCookie', () => {
  it('prefers getSetCookie() when the runtime exposes it', () => {
    const res = {
      getSetCookie: () => ['faya_session=a; Path=/; HttpOnly', 'faya_mfa=b; Max-Age=300'],
      headers: { get: () => null },
    };
    expect(extractSetCookie(res)).toEqual([
      'faya_session=a; Path=/; HttpOnly',
      'faya_mfa=b; Max-Age=300',
    ]);
  });

  it('falls back to headers.get("set-cookie") when getSetCookie is missing (RN path)', () => {
    const res = {
      headers: { get: (name: string) => (name === 'set-cookie' ? 'faya_session=abc; HttpOnly' : null) },
    };
    expect(extractSetCookie(res)).toEqual(['faya_session=abc; HttpOnly']);
  });

  it('returns an empty array when neither API is available', () => {
    expect(extractSetCookie({})).toEqual([]);
    expect(extractSetCookie(null)).toEqual([]);
  });

  it('ignores empty strings from getSetCookie', () => {
    const res = { getSetCookie: () => ['', 'faya_session=x'] };
    expect(extractSetCookie(res)).toEqual(['faya_session=x']);
  });
});

describe('cookieFromHeader', () => {
  it('parses NAME=VALUE up to the first semicolon', () => {
    expect(cookieFromHeader('faya_session=abc.def; Path=/; HttpOnly; SameSite=Lax', 'faya_session')).toBe(
      'abc.def',
    );
  });

  it('parses a header with no attributes', () => {
    expect(cookieFromHeader('faya_session=plain', 'faya_session')).toBe('plain');
  });

  it('strips surrounding quotes from the value', () => {
    expect(cookieFromHeader('faya_session="quoted value"; Path=/', 'faya_session')).toBe('quoted value');
  });

  it('does not match the name embedded inside another token', () => {
    expect(cookieFromHeader('xfaya_session=evil; other=1', 'faya_session')).toBeNull();
  });

  it('matches when joined cookies put the pair after a comma', () => {
    const joined = 'faya_mfa=m1; Max-Age=300, faya_session=s2; Path=/';
    expect(cookieFromHeader(joined, 'faya_session')).toBe('s2');
    expect(cookieFromHeader(joined, 'faya_mfa')).toBe('m1');
  });

  it('returns null for a missing cookie or empty value', () => {
    expect(cookieFromHeader('other=1; HttpOnly', 'faya_session')).toBeNull();
    expect(cookieFromHeader('faya_session=; Path=/', 'faya_session')).toBeNull();
    expect(cookieFromHeader('', 'faya_session')).toBeNull();
  });
});

describe('parseCookieValue', () => {
  it('scans a list of Set-Cookie strings for the requested cookie', () => {
    const list = ['faya_mfa=m1; Max-Age=300', 'faya_session=s2; HttpOnly'];
    expect(parseCookieValue(list, 'faya_session')).toBe('s2');
    expect(parseCookieValue(list, 'faya_mfa')).toBe('m1');
  });

  it('accepts a single header string', () => {
    expect(parseCookieValue('faya_session=solo; Path=/', 'faya_session')).toBe('solo');
  });

  it('returns null for null/undefined input', () => {
    expect(parseCookieValue(null, 'faya_session')).toBeNull();
    expect(parseCookieValue(undefined, 'faya_session')).toBeNull();
    expect(parseCookieValue([], 'faya_session')).toBeNull();
  });
});

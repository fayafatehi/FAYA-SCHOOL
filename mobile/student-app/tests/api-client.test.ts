/**
 * API client contract tests: envelope parsing (success/failure/garbage),
 * base URL resolution, cookie attachment, the 15s AbortController timeout,
 * and the 401 UNAUTHENTICATED self-heal (clear stored session + expired
 * signal with a redirect-loop dedupe window).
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

import {
  ApiError,
  DEFAULT_API_URL,
  getApiBaseUrl,
  onSessionExpired,
  parseEnvelope,
  requestEnvelope,
} from '@/lib/api-client';
import { clearSessionCookie, getSessionCookieAsync } from '@/lib/session-store';

const clearSessionCookieMock = clearSessionCookie as unknown as jest.Mock;
const getSessionCookieAsyncMock = getSessionCookieAsync as unknown as jest.Mock;

const originalFetch = global.fetch;
const originalEnv = process.env.EXPO_PUBLIC_API_URL;

afterEach(() => {
  global.fetch = originalFetch;
  if (originalEnv === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = originalEnv;
});

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('parseEnvelope', () => {
  it('returns the data of a success envelope', () => {
    const data = { role: 'STUDENT', student: { fullName: 'Omar Ali', studentNo: 'FAYA-STU-0001' } };
    expect(parseEnvelope<typeof data>({ ok: true, data }, 200)).toEqual(data);
  });

  it('maps a failure envelope to a typed ApiError with code/message/status', () => {
    const payload = { ok: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } };
    expect(() => parseEnvelope(payload, 401)).toThrow(ApiError);
    try {
      parseEnvelope(payload, 401);
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      const apiError = error as ApiError;
      expect(apiError.code).toBe('INVALID_CREDENTIALS');
      expect(apiError.message).toBe('Invalid email or password');
      expect(apiError.status).toBe(401);
    }
  });

  it('flags UNAUTHENTICATED failures through isAuthFailure()', () => {
    try {
      parseEnvelope({ ok: false, error: { code: 'UNAUTHENTICATED', message: 'Not signed in' } }, 401);
    } catch (error) {
      expect((error as ApiError).isAuthFailure()).toBe(true);
    }
  });

  it('rejects non-envelope payloads with INVALID_RESPONSE', () => {
    expect(() => parseEnvelope(null, 200)).toThrow(ApiError);
    expect(() => parseEnvelope(null, 200)).toThrow(/INVALID_RESPONSE|Unexpected/);
    expect(() => parseEnvelope({ hello: 'world' }, 200)).toThrow(ApiError);
    expect(() => parseEnvelope([1, 2, 3], 200)).toThrow(ApiError);
  });

  it('accepts ok:true with null data (e.g. logout)', () => {
    expect(parseEnvelope({ ok: true, data: null }, 200)).toBeNull();
  });
});

describe('getApiBaseUrl', () => {
  it('defaults to http://localhost:3000 when EXPO_PUBLIC_API_URL is unset', () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    expect(getApiBaseUrl()).toBe(DEFAULT_API_URL);
    expect(DEFAULT_API_URL).toBe('http://localhost:3000');
  });

  it('uses the env override and strips trailing slashes', () => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.faya.school/';
    expect(getApiBaseUrl()).toBe('https://api.faya.school');
  });
});

describe('requestEnvelope', () => {
  it('builds the URL from the base, attaches the stored session cookie, and returns data', async () => {
    const fetchMock = jest.fn(async (input: unknown, init?: RequestInit) => {
      expect(String(input)).toBe(`${DEFAULT_API_URL}/api/v1/portal/summary`);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers.Cookie).toBe('faya_session=stored-session-token');
      expect(headers.Accept).toBe('application/json');
      return jsonResponse({ ok: true, data: { role: 'STUDENT' } });
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const { data, status, response } = await requestEnvelope<{ role: string }>('/api/v1/portal/summary');
    expect(data).toEqual({ role: 'STUDENT' });
    expect(status).toBe(200);
    expect(response).toBeInstanceOf(Response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends a JSON body with Content-Type and passes the method through', async () => {
    const fetchMock = jest.fn(async (_input: unknown, init?: RequestInit) => {
      expect(init?.method).toBe('POST');
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers['Content-Type']).toBe('application/json');
      expect(init?.body).toBe(JSON.stringify({ email: 'a@b.c', password: 'x' }));
      return jsonResponse({ ok: true, data: { mfaRequired: false } });
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const { data } = await requestEnvelope<{ mfaRequired: boolean }>('/api/v1/auth/login', {
      method: 'POST',
      auth: false,
      body: { email: 'a@b.c', password: 'x' },
    });
    expect(data.mfaRequired).toBe(false);
  });

  it('sends credentials: omit on every request so the phone cookie store stays out (M4)', async () => {
    const fetchMock = jest.fn(async (_input: unknown, init?: RequestInit) => {
      expect(init?.credentials).toBe('omit');
      return jsonResponse({ ok: true, data: null });
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await requestEnvelope('/api/v1/notifications', { method: 'POST', auth: false, body: {} });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not attach a cookie when auth is false', async () => {
    const fetchMock = jest.fn(async (_input: unknown, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers.Cookie).toBeUndefined();
      return jsonResponse({ ok: true, data: null });
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await requestEnvelope('/api/v1/auth/logout', { method: 'POST', auth: false });
  });

  it('throws the mapped ApiError (with HTTP status) for failure envelopes', async () => {
    global.fetch = jest.fn(async () => jsonResponse({ ok: false, error: { code: 'RATE_LIMITED', message: 'Slow down' } }, 429)) as unknown as typeof fetch;

    await expect(requestEnvelope('/api/v1/auth/login', { method: 'POST', auth: false, body: {} })).rejects.toMatchObject({
      name: 'ApiError',
      code: 'RATE_LIMITED',
      status: 429,
    });
  });

  it('maps AbortController timeouts to a TIMEOUT ApiError', async () => {
    global.fetch = jest.fn(
      (_input: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('The operation was aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    ) as unknown as typeof fetch;

    await expect(requestEnvelope('/api/v1/portal/summary', { timeoutMs: 25 })).rejects.toMatchObject({
      code: 'TIMEOUT',
      status: 0,
    });
  });

  it('maps network failures to a NETWORK_ERROR ApiError', async () => {
    global.fetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;

    await expect(requestEnvelope('/api/v1/portal/summary')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
    });
  });
});

describe('401 self-heal', () => {
  it('clears the stored session and fires the session-expired signal (deduped)', async () => {
    const listener = jest.fn();
    const unsubscribe = onSessionExpired(listener);
    global.fetch = jest.fn(
      async () =>
        jsonResponse({ ok: false, error: { code: 'UNAUTHENTICATED', message: 'Not signed in' } }, 401),
    ) as unknown as typeof fetch;

    await expect(requestEnvelope('/api/v1/portal/summary')).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      status: 401,
    });
    expect(clearSessionCookieMock).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);

    // A rapid second dead-session failure stays inside the dedupe window:
    // the cookie is dropped again but the UI signal does not repeat.
    await requestEnvelope('/api/v1/portal/summary').catch(() => {});
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('does not clear or notify when no stored session was attached (auth:false)', async () => {
    getSessionCookieAsyncMock.mockClear();
    const listener = jest.fn();
    const unsubscribe = onSessionExpired(listener);
    global.fetch = jest.fn(
      async () =>
        jsonResponse({ ok: false, error: { code: 'INVALID_CREDENTIALS', message: 'Nope' } }, 401),
    ) as unknown as typeof fetch;

    await expect(
      requestEnvelope('/api/v1/auth/login', { method: 'POST', auth: false, body: {} }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(getSessionCookieAsyncMock).not.toHaveBeenCalled();
    expect(clearSessionCookieMock).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});

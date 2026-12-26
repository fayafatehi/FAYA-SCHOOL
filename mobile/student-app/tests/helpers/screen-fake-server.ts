/**
 * Catch-all stand-in server for the every-screen tests (N2): signs one student
 * in, answers every other route with a minimal valid payload ({ items: [] }),
 * and can expire the session so the next authed request answers 401
 * UNAUTHENTICATED — the app's self-heal then drops every screen to sign-in.
 */
import type { RequestMethod } from '@/lib/api-client';

export const STUDENT_EMAIL = 'student-one@example.com';

const state = { expired: false };
const calls: Array<{ method: string; pathname: string }> = [];

function makeResponse(status: number, payload: unknown, setCookie?: string) {
  const text = JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name: string): string | null {
        if (name.toLowerCase() === 'set-cookie') return setCookie ?? null;
        return null;
      },
    },
    text: async () => text,
  };
}

function ok(data: unknown): Record<string, unknown> {
  return { status: 200, payload: { ok: true, data } };
}

function unauthorized(): Record<string, unknown> {
  return { status: 401, payload: { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Sign in first' } } };
}

function cookieToken(init?: RequestInit): string | null {
  const headers = (init?.headers ?? {}) as Record<string, string>;
  const raw = headers.Cookie ?? headers.cookie ?? '';
  const match = /(?:^|;\s*)faya_session=([^;]+)/.exec(raw);
  return match ? decodeURIComponent(match[1]) : null;
}

async function handle(pathname: string, method: RequestMethod, body: Record<string, unknown>, init?: RequestInit): Promise<Record<string, unknown>> {
  if (pathname === '/api/v1/auth/login' && method === 'POST') {
    state.expired = false;
    return { ...ok({ mfaRequired: false }), setCookie: 'faya_session=token-student; Path=/; HttpOnly' };
  }
  if (pathname === '/api/v1/auth/logout' && method === 'POST') {
    return ok({ signedOut: true });
  }
  const authed = cookieToken(init) !== null;
  if (!authed || state.expired) return unauthorized();
  if (pathname === '/api/v1/auth/me' && method === 'GET') {
    return ok({
      user: { id: 'student-user-1', email: STUDENT_EMAIL, name: 'Student One' },
      roles: ['STUDENT'],
    });
  }
  // Minimal valid payload everywhere else — the screens must not crash on it.
  return ok({ items: [] });
}

export const screenServer = {
  calls,
  reset(): void {
    state.expired = false;
    calls.length = 0;
  },
  install(): void {
    const impl = async (request: unknown, init?: RequestInit) => {
      const url = typeof request === 'string' ? request : (request as { url: string }).url;
      const method = ((init?.method ?? 'GET') as RequestMethod).toUpperCase() as RequestMethod;
      let body: Record<string, unknown> = {};
      if (typeof init?.body === 'string' && init.body.length > 0) {
        try {
          body = JSON.parse(init.body) as Record<string, unknown>;
        } catch {
          body = {};
        }
      }
      let pathname = url;
      try {
        pathname = new URL(url).pathname;
      } catch {
        // relative URL — use as-is
      }
      calls.push({ method, pathname });
      const result = await handle(pathname, method, body, init);
      const { status, payload, ...rest } = result as { status: number; payload: unknown; setCookie?: string };
      return makeResponse(status, payload, rest.setCookie);
    };
    (globalThis as { fetch: unknown }).fetch = jest.fn(impl) as unknown as typeof fetch;
  },
  /** The session died on the server: every authed request answers 401. */
  expire(): void {
    state.expired = true;
  },
};

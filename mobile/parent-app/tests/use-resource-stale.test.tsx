/**
 * N2b: the screen must never draw the OLD view's data under the NEW key.
 * The child switch (child A → child B on parent Fees) changes the view key;
 * the reset used to run in an effect, so one render still carried child A's
 * figures under child B. The hook now derives the view at render time:
 * while the state belongs to another key, nothing of it is returned.
 *
 * This test draws the REAL useFees hook (real resource-core + real portal
 * normalizers, fetch stubbed per child) and records EVERY render. It fails
 * on 6771398 with "rendered child A's figures under child B".
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { AuthProvider, useAuth, type AuthContextValue } from '@/lib/auth-context';
import { useFees } from '@/lib/use-summary';
import { __reset as resetSecureStore, __store as secureStoreMap } from './helpers/secure-store-stub';
import { __store as asyncStorageMap } from './helpers/async-storage-stub';

jest.mock('@react-native-async-storage/async-storage', () => require('./helpers/async-storage-stub'));
jest.mock('expo-secure-store', () => require('./helpers/secure-store-stub'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FEES_A = {
  child: { studentId: 'child-a', fullName: 'Child A' },
  invoices: [{ id: 'inv-a1', total: 100 }],
  payments: [],
};
const FEES_B = {
  child: { studentId: 'child-b', fullName: 'Child B' },
  invoices: [{ id: 'inv-b1', total: 250 }],
  payments: [],
};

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

function ok(data: unknown) {
  return makeResponse(200, { ok: true, data });
}

function installFetch(): void {
  const impl = async (request: unknown, init?: RequestInit) => {
    const url = typeof request === 'string' ? request : (request as { url: string }).url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const u = new URL(url);
    if (u.pathname === '/api/v1/auth/login' && method === 'POST') {
      return makeResponse(200, { ok: true, data: { mfaRequired: false } }, 'faya_session=token-parent; Path=/; HttpOnly');
    }
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const authed = /faya_session=/.test(headers.Cookie ?? '');
    if (!authed) return makeResponse(401, { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Sign in first' } });
    if (u.pathname === '/api/v1/auth/me') {
      return ok({ user: { id: 'parent-1', email: 'parent-one@example.com', name: 'Parent One' }, roles: ['PARENT'] });
    }
    if (u.pathname === '/api/v1/portal/fees') {
      const child = u.searchParams.get('studentId') ?? '';
      return ok(child === 'child-b' ? FEES_B : FEES_A);
    }
    return ok({ items: [] });
  };
  (globalThis as { fetch: unknown }).fetch = jest.fn(impl) as unknown as typeof fetch;
}

type Seen = { studentId: string | null; childOnScreen: string | null };
const seen: Seen[] = [];

let authRef: AuthContextValue | null = null;
function AuthProbe(): null {
  authRef = useAuth();
  return null;
}

function FeesProbe({ studentId }: { studentId: string }): null {
  const fees = useFees(studentId);
  seen.push({ studentId, childOnScreen: fees.data?.child.studentId ?? null });
  return null;
}

beforeEach(() => {
  jest.useFakeTimers({ now: 1_766_700_000_000 });
  installFetch();
  asyncStorageMap.clear();
  resetSecureStore();
  secureStoreMap.clear();
  seen.length = 0;
});

afterEach(async () => {
  jest.useRealTimers();
});

describe('useResource never shows the old view under the new key (N2b)', () => {
  it('child A then child B: no render holds child A’s figures under child B', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <AuthProvider>
          <AuthProbe />
          <FeesProbe studentId="child-a" />
        </AuthProvider>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await authRef?.signIn('parent-one@example.com', 'correct password');
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Child A's figures are on screen under child A.
    expect(seen.at(-1)).toEqual({ studentId: 'child-a', childOnScreen: 'child-a' });

    seen.length = 0;
    // The parent switches to child B.
    await act(async () => {
      renderer.update(
        <AuthProvider>
          <AuthProbe />
          <FeesProbe studentId="child-b" />
        </AuthProvider>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // NO render drew child A's figures under child B.
    const flash = seen.filter((frame) => frame.studentId === 'child-b' && frame.childOnScreen === 'child-a');
    expect(flash).toEqual([]);

    // And child B's figures arrive under child B.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(seen.at(-1)).toEqual({ studentId: 'child-b', childOnScreen: 'child-b' });
  });
});

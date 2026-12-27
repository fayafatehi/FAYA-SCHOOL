/**
 * N2b (student app): the screen must never draw the OLD view's data under
 * the NEW key. Switching the homework filter (upcoming → all) changes the
 * view key; the reset used to run in an effect, so one render still carried
 * the old list under the new filter. The hook now derives the view at render
 * time: while the state belongs to another key, nothing of it is returned.
 *
 * This test draws the REAL useHomework hook (real resource-core + real
 * normalizers, fetch stubbed per filter) and records EVERY render. It fails
 * on 6771398 with "rendered the upcoming list under the all filter".
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { AuthProvider, useAuth, type AuthContextValue } from '@/lib/auth-context';
import { useHomework } from '@/lib/use-summary';
import { __reset as resetSecureStore, __store as secureStoreMap } from './helpers/secure-store-stub';
import { __store as asyncStorageMap } from './helpers/async-storage-stub';

jest.mock('@react-native-async-storage/async-storage', () => require('./helpers/async-storage-stub'));
jest.mock('expo-secure-store', () => require('./helpers/secure-store-stub'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UPCOMING = { items: [{ id: 'hw-upcoming-1', title: 'Due soon' }] };
const ALL = { items: [{ id: 'hw-all-1', title: 'Everything' }, { id: 'hw-upcoming-1', title: 'Due soon' }] };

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
      return makeResponse(200, { ok: true, data: { mfaRequired: false } }, 'faya_session=token-student; Path=/; HttpOnly');
    }
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const authed = /faya_session=/.test(headers.Cookie ?? '');
    if (!authed) return makeResponse(401, { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Sign in first' } });
    if (u.pathname === '/api/v1/auth/me') {
      return ok({ user: { id: 'student-user-1', email: 'student-one@example.com', name: 'Student One' }, roles: ['STUDENT'] });
    }
    if (u.pathname === '/api/v1/assignments') {
      return ok(u.searchParams.get('upcoming') === '1' ? UPCOMING : ALL);
    }
    return ok({ items: [] });
  };
  (globalThis as { fetch: unknown }).fetch = jest.fn(impl) as unknown as typeof fetch;
}

type Seen = { filter: string; idsOnScreen: string[] };
const seen: Seen[] = [];

let authRef: AuthContextValue | null = null;
function AuthProbe(): null {
  authRef = useAuth();
  return null;
}

let setFilterRef: ((filter: 'upcoming' | 'all') => void) | null = null;

function HomeworkProbe(): null {
  const homework = useHomework();
  setFilterRef = homework.setFilter;
  seen.push({ filter: homework.filter, idsOnScreen: (homework.data ?? []).map((item) => item.id) });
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

describe('useResource never shows the old view under the new key (N2b, student)', () => {
  it('upcoming then all: no render holds the upcoming list under the all filter', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <AuthProvider>
          <AuthProbe />
          <HomeworkProbe />
        </AuthProvider>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await authRef?.signIn('student-one@example.com', 'correct password');
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // The upcoming list is on screen under the upcoming filter.
    expect(seen.at(-1)).toEqual({ filter: 'upcoming', idsOnScreen: ['hw-upcoming-1'] });

    seen.length = 0;
    // The student switches the page to the full list.
    await act(async () => {
      setFilterRef?.('all');
      await Promise.resolve();
      await Promise.resolve();
    });

    // NO render drew the upcoming-only list under the all filter.
    const flash = seen.filter(
      (frame) => frame.filter === 'all' && !frame.idsOnScreen.includes('hw-all-1') && frame.idsOnScreen.length > 0,
    );
    expect(flash).toEqual([]);

    // And the full list arrives under the all filter.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(seen.at(-1)?.filter).toBe('all');
    expect(seen.at(-1)?.idsOnScreen).toContain('hw-all-1');
    expect(renderer).toBeDefined();
  });
});

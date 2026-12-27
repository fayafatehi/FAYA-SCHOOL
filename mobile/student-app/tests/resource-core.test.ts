/**
 * M2: the pure resource state machine that powers useResource.
 *
 * Fails on the old code: there was no resource-core module and no view-key
 * reset, no request-token discard and no stale-keep rule — the old hook kept
 * person A's (or child A's) data on screen after sign-out or a child switch,
 * applied late answers for the previous view, and silently kept old data when
 * a refresh failed.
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

import { ApiError } from '@/lib/api-client';
import {
  initialResourceShape,
  reduceResource,
  resourceKey,
  type ResourceEvent,
  type ResourceShape,
} from '@/lib/resource-core';

const err = (code = 'UNKNOWN', status = 0) => new ApiError(code, 'boom', status);

function start<T>(
  state: ResourceShape<T>,
  key: string,
  reqId: number,
  mode: 'initial' | 'refresh' = 'initial',
): ResourceShape<T> {
  return reduceResource<T>(state, { type: 'loadStart', key, reqId, mode });
}

function ok<T>(state: ResourceShape<T>, key: string, reqId: number, data: T): ResourceShape<T> {
  return reduceResource<T>(state, { type: 'loadOk', key, reqId, data });
}

function fail(state: ResourceShape<string>, key: string, reqId: number, error: ApiError): ResourceShape<string> {
  return reduceResource<string>(state, { type: 'loadError', key, reqId, error });
}

describe('resourceKey', () => {
  it('separates person, child, months and box views', () => {
    expect(resourceKey('u1', 'c1', 3, 'inbox')).not.toBe(resourceKey('u1', 'c2', 3, 'inbox'));
    expect(resourceKey('u1', 'c1', 3, 'inbox')).not.toBe(resourceKey('u1', 'c1', 6, 'inbox'));
    expect(resourceKey('u1', 'c1', 3, 'inbox')).not.toBe(resourceKey('u1', 'c1', 3, 'sent'));
    expect(resourceKey('u1', 'c1', 3, 'inbox')).not.toBe(resourceKey('u2', 'c1', 3, 'inbox'));
    expect(resourceKey(null)).not.toBe(resourceKey('u1'));
  });
});

describe('person A signs out, person B signs in with a failing connection', () => {
  it('clears A completely and shows only an error for B (never A data)', () => {
    const keyA = resourceKey('user-A');
    let state = initialResourceShape<string>();
    state = start(state, keyA, 1);
    state = ok(state, keyA, 1, 'A-private-data');

    // Sign-out / session end: everything of A is gone.
    state = reduceResource<string>(state, { type: 'reset' });
    expect(state.data).toBeNull();
    expect(state.dataKey).toBeNull();
    expect(state.error).toBeNull();
    expect(state.stale).toBe(false);

    // Person B signs in (new key) with a failing connection.
    const keyB = resourceKey('user-B');
    state = start(state, keyB, 2);
    state = fail(state, keyB, 2, err());
    expect(state.data).toBeNull();
    expect(state.stale).toBe(false);
    expect(state.error).not.toBeNull();
    expect(state.loading).toBe(false);
  });
});

describe('child A then child B with a failing connection (parent fees/absences)', () => {
  it('never shows child A figures under child B', () => {
    const keyA = resourceKey('user-1', 'child-A', 3);
    const keyB = resourceKey('user-1', 'child-B', 3);
    let state = initialResourceShape<string>();
    state = start(state, keyA, 1);
    state = ok(state, keyA, 1, 'A-figures');

    // The child switch changes the key: old data is dropped immediately.
    state = reduceResource<string>(state, { type: 'reset' });
    expect(state.data).toBeNull();

    state = start(state, keyB, 2);
    state = fail(state, keyB, 2, err());
    expect(state.data).toBeNull();
    expect(state.stale).toBe(false);
    expect(state.error).not.toBeNull();
  });
});

describe('a slow answer for A that arrives after B switched', () => {
  it('is thrown away (request token + key guard)', () => {
    const keyA = resourceKey('user-1', 'child-A', 3);
    const keyB = resourceKey('user-1', 'child-B', 3);
    let state = initialResourceShape<string>();
    state = start(state, keyA, 1); // A's fetch is in flight
    state = reduceResource<string>(state, { type: 'reset' });
    state = start(state, keyB, 2); // B's fetch starts
    state = ok(state, keyB, 2, 'B-figures');

    // A's answer finally arrives for the OLD request → must be ignored.
    const after = ok(state, keyA, 1, 'A-figures-late');
    expect(after).toBe(state);
    expect(after.data).toBe('B-figures');
  });
});

describe('the same person refreshing the same page with a failing connection', () => {
  it('keeps the old data but flags it stale', () => {
    const key = resourceKey('user-1', 'child-A', 3);
    let state = initialResourceShape<string>();
    state = start(state, key, 1);
    state = ok(state, key, 1, 'current-view');
    state = start(state, key, 2, 'refresh');
    state = fail(state, key, 2, err());
    expect(state.data).toBe('current-view');
    expect(state.stale).toBe(true);
    expect(state.error).not.toBeNull();
    expect(state.refreshing).toBe(false);

    // A later successful refresh clears the flag again.
    state = start(state, key, 3, 'refresh');
    expect(state.stale).toBe(false);
    state = ok(state, key, 3, 'fresh');
    expect(state.data).toBe('fresh');
    expect(state.stale).toBe(false);
    expect(state.error).toBeNull();
  });
});

describe('event ordering guards', () => {
  it('ignores answers that arrive before the matching loadStart', () => {
    let state = initialResourceShape<string>();
    const early = ok(state, resourceKey('x'), 9, 'ghost');
    expect(early).toBe(state);
  });

  it('never applies a set() from a previous view after a reset', () => {
    const keyA = resourceKey('user-A');
    let state = initialResourceShape<string>();
    state = start(state, keyA, 1);
    state = ok(state, keyA, 1, 'A-view');
    state = reduceResource<string>(state, { type: 'reset' });
    const after = reduceResource<string>(state, {
      type: 'setData',
      action: () => 'mutated-after-reset',
    });
    expect(after.data).toBeNull();
  });
});

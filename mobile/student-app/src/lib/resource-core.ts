/**
 * Pure state machine behind the portal data hooks (M2).
 *
 * Every fetch belongs to a *view key*: the signed-in person plus everything
 * the fetch depends on (selected child, months window, message box, …).
 * Rules implemented here — all decided without React so ts-jest can test them:
 * - `reset` (sign-out, session end, another person, another view) clears
 *   everything; nothing of the previous view survives.
 * - every load carries a request token; answers for an older token or another
 *   key (a slow answer for the previous person/child) are thrown away.
 * - a failed refresh keeps old data ONLY when the displayed data belongs to
 *   the same view (same person, same page) and flags it `stale`; a failure
 *   for a different view shows an error and no data.
 * No react-native / react imports — unit-tested in a plain node environment.
 */
import type { ApiError } from './api-client';

/** Stable view key: identity of the person + everything the fetch depends on. */
export function resourceKey(
  ...parts: ReadonlyArray<string | number | boolean | null | undefined>
): string {
  return parts
    .map((part) => {
      if (part === null || part === undefined) return '\u0000';
      if (typeof part === 'string') return part.replace(/[\u0000\u0001]/g, '');
      return String(part);
    })
    .join('\u0001');
}

export type ResourceEvent<T> =
  | { type: 'reset' }
  | { type: 'loadStart'; key: string; reqId: number; mode: 'initial' | 'refresh' }
  | { type: 'loadOk'; key: string; reqId: number; data: T }
  | { type: 'loadError'; key: string; reqId: number; error: ApiError }
  /** Screen-local data update (mark-read style) for the CURRENT view only. */
  | { type: 'setData'; action: ResourceUpdate<T> };

/** Mirrors React's SetStateAction for data — kept react-free on purpose. */
export type ResourceUpdate<T> = T | null | ((prev: T | null) => T | null);

export type ResourceShape<T> = {
  key: string | null;
  reqId: number;
  data: T | null;
  /** View key the currently displayed data was loaded for (null = no data). */
  dataKey: string | null;
  loading: boolean;
  refreshing: boolean;
  error: ApiError | null;
  /** True when `data` is kept after a failed same-view refresh. */
  stale: boolean;
};

export function initialResourceShape<T>(): ResourceShape<T> {
  return {
    key: null,
    reqId: 0,
    data: null,
    dataKey: null,
    loading: false,
    refreshing: false,
    error: null,
    stale: false,
  };
}

export function reduceResource<T>(state: ResourceShape<T>, event: ResourceEvent<T>): ResourceShape<T> {
  switch (event.type) {
    case 'reset':
      // Sign-out, session end, another person, or another child/months/box
      // view: nothing of the previous view survives. The next loadStart
      // adopts a fresh request token, so in-flight answers stay stale.
      return initialResourceShape<T>();

    case 'loadStart': {
      // The hook is the single source of request tokens: adopt the token it
      // assigned (any answer carrying an older one is discarded later).
      return {
        ...state,
        key: event.key,
        reqId: event.reqId,
        loading: event.mode === 'initial',
        refreshing: event.mode === 'refresh',
        error: null,
        stale: false,
      };
    }

    case 'loadOk': {
      // A late answer for a previous person/child/view is thrown away.
      if (event.reqId !== state.reqId || event.key !== state.key) return state;
      return {
        ...state,
        data: event.data,
        dataKey: event.key,
        loading: false,
        refreshing: false,
        error: null,
        stale: false,
      };
    }

    case 'loadError': {
      if (event.reqId !== state.reqId || event.key !== state.key) return state;
      // Old data may stay only when it belongs to this exact view (same
      // person refreshing the same page) — flagged stale, error shown too.
      const sameViewData = state.data !== null && state.dataKey === event.key;
      return {
        ...state,
        loading: false,
        refreshing: false,
        error: event.error,
        stale: sameViewData,
        data: sameViewData ? state.data : null,
        dataKey: sameViewData ? state.dataKey : null,
      };
    }

    case 'setData': {
      // Screen-local updates (mark a message read …) apply to the current
      // view's data only — after a reset there is nothing to update.
      if (state.dataKey === null || state.dataKey !== state.key) return state;
      const action = event.action;
      const next =
        typeof action === 'function'
          ? (action as (prev: T | null) => T | null)(state.data)
          : action;
      return { ...state, data: next };
    }
  }
}

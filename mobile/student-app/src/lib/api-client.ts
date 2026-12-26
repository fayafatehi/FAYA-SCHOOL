/**
 * Typed fetch wrapper for the FAYA v1 REST API.
 * - Base URL: EXPO_PUBLIC_API_URL (default http://localhost:3000)
 * - Envelope: { ok:true, data } | { ok:false, error:{ code, message } }
 * - Auth: `Cookie: faya_session=<stored>` (httpOnly JWT session cookie)
 * - 15s AbortController timeout, typed ApiError everywhere.
 */
import { clearSessionCookie, getSessionCookieAsync } from './session-store';

export const DEFAULT_API_URL = 'http://localhost:3000';
export const DEFAULT_TIMEOUT_MS = 15000;

/** Debounce window for session-expired notifications (redirect-loop guard). */
const SESSION_EXPIRED_DEDUPE_MS = 3000;

type SessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();
let lastSessionExpiredAt = 0;

/**
 * Subscribes to the "session expired" signal (401 UNAUTHENTICATED while a
 * stored session cookie was attached). Returns an unsubscribe function.
 * The app-wide listener drops the UI to the login screen (self-heal).
 */
export function onSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

function notifySessionExpired(): void {
  const now = Date.now();
  if (now - lastSessionExpiredAt < SESSION_EXPIRED_DEDUPE_MS) return; // loop guard
  lastSessionExpiredAt = now;
  for (const listener of Array.from(sessionExpiredListeners)) {
    try {
      listener();
    } catch {
      // listener errors must never break the request path
    }
  }
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  /** Optional envelope error.details (e.g. { opensAt } on EXAM_NOT_OPEN). */
  readonly details: unknown;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details ?? null;
  }

  /** 401 UNAUTHENTICATED — session cookie missing/expired (self-heal signal). */
  isAuthFailure(): boolean {
    return this.code === 'UNAUTHENTICATED';
  }
}

export type RequestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * True when the request body is a FormData instance (multipart upload, e.g.
 * assignment submissions). Such bodies must be passed to fetch untouched:
 * NO JSON.stringify and NO manual Content-Type (the runtime adds the
 * multipart boundary). Exported as a pure helper so the detection logic is
 * unit-testable in the node environment (global FormData exists in Node ≥18
 * and in React Native).
 */
export function isMultipartBody(body: unknown): boolean {
  return typeof FormData !== 'undefined' && body instanceof FormData;
}

export type RequestOptions = {
  method?: RequestMethod;
  body?: unknown;
  headers?: Record<string, string>;
  /** Attach the stored faya_session cookie (default true). */
  auth?: boolean;
  timeoutMs?: number;
};

export type EnvelopeFailure = {
  ok: false;
  error: { code: string; message: string; details?: unknown };
};

/**
 * M4 release guard: a release build must never talk to http://localhost:3000
 * or any plain-http origin. Development keeps the localhost default.
 * Checked at every request (getApiBaseUrl) so a wrongly configured release
 * fails loudly instead of silently pointing at localhost.
 */
export function resolveApiBaseUrl(raw: string | undefined, isDev: boolean): string {
  const value = (typeof raw === 'string' ? raw.trim() : '').replace(/\/+$/, '');
  if (value.length === 0) {
    if (isDev) return DEFAULT_API_URL;
    throw new Error(
      'FAYA: EXPO_PUBLIC_API_URL is missing — release builds refuse the default http://localhost:3000. Set EXPO_PUBLIC_API_URL to an https:// server address.',
    );
  }
  if (!isDev && !value.startsWith('https://')) {
    throw new Error(
      `FAYA: release builds refuse a non-https API URL (${value}). Set EXPO_PUBLIC_API_URL to an https:// server address.`,
    );
  }
  return value;
}

/** __DEV__ is undefined under ts-jest — tests then run with dev semantics. */
function isDevRuntime(): boolean {
  return typeof __DEV__ === 'undefined' ? true : __DEV__ === true;
}

export function getApiBaseUrl(): string {
  return resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, isDevRuntime());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Parses the success/failure envelope into T or throws a typed ApiError. */
export function parseEnvelope<T>(payload: unknown, status: number): T {
  if (isRecord(payload) && payload.ok === true) {
    return (payload.data ?? null) as T;
  }
  if (isRecord(payload) && payload.ok === false && isRecord(payload.error)) {
    const error = payload.error;
    const code = typeof error.code === 'string' && error.code.length > 0 ? error.code : 'UNKNOWN';
    const message = typeof error.message === 'string' && error.message.length > 0 ? error.message : 'Request failed';
    throw new ApiError(code, message, status, error.details);
  }
  throw new ApiError('INVALID_RESPONSE', 'Unexpected response from the server', status);
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError';
}

export type RequestResult<T> = {
  data: T;
  response: Response;
  status: number;
};

/**
 * Performs the request and returns the parsed envelope data PLUS the raw
 * response (needed by the auth flow to capture Set-Cookie headers).
 */
export async function requestEnvelope<T>(
  path: string,
  options: RequestOptions = {},
): Promise<RequestResult<T>> {
  const base = getApiBaseUrl();
  const url = `${base}${path.startsWith('/') ? path : `/${path}`}`;
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  let sessionAttached = false;
  try {
    const headers: Record<string, string> = { Accept: 'application/json', ...(options.headers ?? {}) };
    if (options.auth !== false) {
      const cookie = await getSessionCookieAsync();
      if (cookie) {
        headers.Cookie = `faya_session=${cookie}`;
        sessionAttached = true;
      }
    }
    const multipart = isMultipartBody(options.body);
    if (options.body !== undefined && !multipart) headers['Content-Type'] = 'application/json';
    response = await fetch(url, {
      // M4: the phone's own cookie store must stay out of the way — the app
      // attaches its session cookie by hand. Verified in the installed Expo
      // fetch: Android NativeRequest.kt sets CookieJar.NO_COOKIES when
      // credentials != INCLUDE (manual Cookie header still sent, response
      // Set-Cookie still returned to JS); iOS ExpoURLSessionTask.swift sets
      // httpShouldHandleCookies = false (same guarantees) and applies the
      // JS headers afterwards (fetch.ts defaults credentials to 'include',
      // so every call must pass 'omit' explicitly).
      credentials: 'omit' as RequestCredentials,
      method: options.method ?? 'GET',
      headers,
      body:
        options.body === undefined
          ? undefined
          : multipart
            ? (options.body as unknown as BodyInit) // FormData: pass as-is
            : JSON.stringify(options.body),
      signal: controller.signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw new ApiError('TIMEOUT', `Request timed out after ${timeoutMs} ms`, 0);
    }
    throw new ApiError('NETWORK_ERROR', error instanceof Error ? error.message : 'Network request failed', 0);
  } finally {
    clearTimeout(timer);
  }

  const status = response.status;
  const text = await response.text().catch(() => '');
  let payload: unknown = null;
  if (text.length > 0) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  try {
    return { data: parseEnvelope<T>(payload, status), response, status };
  } catch (error) {
    // Self-heal: a 401 UNAUTHENTICATED while a session cookie was attached
    // means the stored JWT is dead/expired. Discard it and signal the app to
    // route back to login (deduped to guard against redirect loops).
    if (error instanceof ApiError && error.isAuthFailure() && sessionAttached) {
      try {
        await clearSessionCookie();
      } catch {
        // best-effort: never mask the original ApiError
      }
      notifySessionExpired();
    }
    throw error;
  }
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { data } = await requestEnvelope<T>(path, options);
  return data;
}

"use client"

import { useCallback, useState } from "react"

export class ApiError extends Error {
  code: string
  /** M2: the server can attach safe details (e.g. a receipt number). */
  details?: unknown
  constructor(code: string, message: string, details?: unknown) {
    super(message)
    this.code = code
    this.details = details
  }
}

export async function apiRequest<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  })
  let body: { ok?: boolean; data?: T; error?: { code: string; message: string; details?: unknown } } | null = null
  try {
    body = await res.json()
  } catch {
    // non-JSON response
  }
  if (!res.ok || !body?.ok) {
    // 401 mid-session = the session is no longer valid (expired, revoked, or
    // the user was removed). Send the browser through sign-in instead of
    // leaving broken widgets behind; the login page's own failed attempts
    // stay where they are.
    if (res.status === 401 && typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      const next = encodeURIComponent(window.location.pathname + window.location.search)
      window.location.assign(`/login?next=${next}`)
    }
    if (body?.error?.code === "BUSY" && document.documentElement.lang === "ar") {
      throw new ApiError("BUSY", "النظام مشغول الآن. تأكد هل حُفظ التغيير، ثم حاول مرة أخرى.")
    }
    throw new ApiError(body?.error?.code ?? "ERROR", body?.error?.message ?? "Request failed", body?.error?.details)
  }
  return body.data as T
}

export function useMutation() {
  const [pending, setPending] = useState(false)
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setPending(true)
    try {
      return await fn()
    } finally {
      setPending(false)
    }
  }, [])
  return { pending, run }
}

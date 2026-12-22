"use client"

import { useCallback, useState } from "react"

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export async function apiRequest<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  })
  let body: { ok?: boolean; data?: T; error?: { code: string; message: string } } | null = null
  try {
    body = await res.json()
  } catch {
    // non-JSON response
  }
  if (!res.ok || !body?.ok) {
    throw new ApiError(body?.error?.code ?? "ERROR", body?.error?.message ?? "Request failed")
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

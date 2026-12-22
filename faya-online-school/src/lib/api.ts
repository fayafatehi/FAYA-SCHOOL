// Uniform REST envelope + route handler guards.
// Every API response: { ok: true, data } | { ok: false, error: { code, message, details? } }

import { NextResponse } from "next/server"
import { ZodError } from "zod"
import { getSession, type SessionPayload } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status })
}

export function fail(code: string, message: string, status = 400, details?: unknown) {
  return NextResponse.json({ ok: false, error: { code, message, details } }, { status })
}

type GuardResult =
  | { ok: true; session: SessionPayload }
  | { ok: false; response: NextResponse }

export async function guard(req: Request, permission?: string): Promise<GuardResult> {
  const session = await getSession()
  if (!session) {
    return { ok: false, response: fail("UNAUTHENTICATED", "Authentication required", 401) }
  }
  if (permission && !hasPermission(session.perms, permission)) {
    return { ok: false, response: fail("FORBIDDEN", "Insufficient permissions", 403) }
  }
  return { ok: true, session }
}

export function isGuardFailure(g: GuardResult): g is { ok: false; response: NextResponse } {
  return !g.ok
}

/** Wraps a handler with consistent error mapping (zod / unique / unexpected). */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof ZodError) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, e.issues)
    }
    const err = e as { code?: string; message?: string }
    if (err.code === "P2002") {
      return fail("DUPLICATE", "A record with the same unique value already exists", 409)
    }
    if (err.code === "P2025") {
      return fail("NOT_FOUND", "Record not found", 404)
    }
    console.error("[api] unexpected error:", err)
    return fail("INTERNAL", "Unexpected server error", 500)
  }
}

export interface ListParams {
  page: number
  pageSize: number
  skip: number
  take: number
  search: string
  sortDir: "asc" | "desc"
}

export function parseListParams(url: URL, defaultPageSize = 10): ListParams {
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") ?? defaultPageSize) || defaultPageSize))
  const search = (url.searchParams.get("search") ?? "").trim()
  const sortDir = url.searchParams.get("sortDir") === "asc" ? "asc" : "desc"
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize, search, sortDir }
}

export function listMeta(total: number, p: { page: number; pageSize: number }) {
  return { total, page: p.page, pageSize: p.pageSize, pages: Math.max(1, Math.ceil(total / p.pageSize)) }
}

export { toCsv } from "@/lib/csv"

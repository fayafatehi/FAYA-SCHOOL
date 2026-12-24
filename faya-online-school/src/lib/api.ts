// Uniform REST envelope + route handler guards.
// Every API response: { ok: true, data } | { ok: false, error: { code, message, details? } }

import { NextResponse } from "next/server"
import { ZodError } from "zod"
import { db } from "@/lib/prisma"
import { getSession, type SessionPayload } from "@/lib/auth/session"
import { hasPermission, resolveRolePerms } from "@/lib/rbac"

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
  // A valid JWT signature is not authorization on its own: resolve the session
  // user in the database so a token issued before the user was deleted or
  // deactivated cannot keep acting until expiry, and permission checks use
  // CURRENT role assignments instead of login-time claims.
  const user = await db.user.findUnique({
    where: { id: session.sub },
    select: { isActive: true, roles: { select: { role: { select: { key: true } } } } },
  })
  if (!user || !user.isActive) {
    return { ok: false, response: fail("UNAUTHENTICATED", "Session user no longer active", 401) }
  }
  const roles = user.roles.map((r) => r.role.key)
  const fresh: SessionPayload = { ...session, roles, perms: resolveRolePerms(roles) }
  if (permission && !hasPermission(fresh.perms, permission)) {
    return { ok: false, response: fail("FORBIDDEN", "Insufficient permissions", 403) }
  }
  return { ok: true, session: fresh }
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
    // The database could not get to it in time: too many requests at the same
    // moment, or a conflict that repeated. Not a fault in the request.
    if (err.code === "P1008" || err.code === "P2024" || err.code === "P2028" || err.code === "P2034") {
      console.error("[api] database busy:", err)
      return fail("BUSY", "The system is busy right now. Check whether your change was saved, then try again.", 503)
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

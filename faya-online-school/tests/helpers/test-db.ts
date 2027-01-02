/**
 * A throwaway SQLite database for tests that need real queries. Import this
 * before anything that imports "@/lib/prisma": it points DATABASE_URL at a new
 * file in the temp folder, so no other database is ever touched.
 */
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"

const dir = mkdtempSync(path.join(os.tmpdir(), "faya-test-"))
// connection_limit=1 serializes every query on one connection: concurrent
// transactions (three enrolments at once, fee generation) queue cleanly
// instead of racing SQLite's file lock and dying with a socket timeout.
// Dev and production databases are not affected — this URL is a throwaway.
// With one connection, tests for requests at the same moment say nothing about
// PostgreSQL, where requests really do run side by side. Repeat those there.
export const TEST_DATABASE_URL = `file:${path.join(dir, "test.db")}?connection_limit=1`
process.env.DATABASE_URL = TEST_DATABASE_URL
process.env.AUTH_SECRET = "test-secret-only-for-automated-tests-0123456789"

const APP_ROOT = path.resolve(__dirname, "../..")

// The app keeps uploads in .data/uploads under the current folder. Tests run in
// the throwaway folder, so they never write to, read or delete the real uploads
// of the computer they run on.
process.chdir(dir)

export function prismaCli(...args: string[]): string {
  return execFileSync(process.execPath, [path.join(APP_ROOT, "node_modules/prisma/build/index.js"), ...args], {
    cwd: APP_ROOT,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    encoding: "utf8",
    stdio: "pipe",
  })
}

/** Creates every table from prisma/schema.prisma. */
export function createTestDatabase(): void {
  prismaCli("db", "push", "--skip-generate")
}

export function removeTestDatabase(): void {
  process.chdir(APP_ROOT)
  rmSync(dir, { recursive: true, force: true })
}

let current: string | undefined

/**
 * U1: the mfa step of the sign-in flow — the route reads the faya_mfa cookie
 * through the same mocked headers. A test sets it with setMfaCookie().
 */
let mfaCookie: string | undefined
export function setMfaCookie(token: string | undefined): void {
  mfaCookie = token
}

/**
 * Stand-in for next/headers: requests carry the session of the last signInAs().
 * withSession() runs a request inside its OWN session context (AsyncLocalStorage),
 * so several students can fire requests at the same moment in one test.
 */
import { AsyncLocalStorage } from "node:async_hooks"
const sessionStore = new AsyncLocalStorage<string>()
export const headersMock = {
  cookies: async () => ({
    get: (name: string) => {
      if (name === "faya_mfa") return mfaCookie ? { value: mfaCookie } : undefined
      const value = sessionStore.getStore() ?? current
      return name === "faya_session" && value ? { value } : undefined
    },
  }),
}

/** Runs fn with this session cookie, without touching the global `current`. */
export function withSession<T>(session: string, fn: () => Promise<T>): Promise<T> {
  return sessionStore.run(session, fn)
}

/** Makes a user with this role, unless given one, and signs them in. */
export async function signInAs(roleKey: string, userId?: string): Promise<string> {
  const { db } = await import("@/lib/prisma")
  const { signSession } = await import("@/lib/auth/session")
  const role = await db.role.upsert({ where: { key: roleKey }, update: {}, create: { key: roleKey, name: roleKey, nameAr: roleKey } })
  const id =
    userId ??
    (
      await db.user.create({
        data: { email: `${roleKey.toLowerCase()}-${Date.now()}-${Math.random()}@test.local`, passwordHash: "x", fullName: roleKey, roles: { create: { roleId: role.id } } },
      })
    ).id
  // U1: the token mirrors the real one — it carries the account's session
  // version, so a session for a user whose version moved is refused, exactly
  // like the real sign-in.
  const user = await db.user.findUnique({ where: { id }, include: { roles: { include: { role: { select: { key: true } } } } } })
  current = await signSession({
    sub: id,
    email: user?.email ?? "",
    name: user?.fullName ?? roleKey,
    locale: user?.locale ?? "en",
    roles: user?.roles.map((r) => r.role.key) ?? [roleKey],
    perms: [],
    sv: user?.sessionVersion ?? 0,
  })
  return id
}

export function signOut(): void {
  current = undefined
}

/** U1: routes re-issue the session cookie of the own browser — a test takes
 *  it from the answer and keeps going with it. */
export function setSessionCookie(token: string | undefined): void {
  current = token
}

export function jsonRequest(url: string, method = "GET", body?: unknown): Request {
  return new Request(new URL(url, "http://localhost:3000"), {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

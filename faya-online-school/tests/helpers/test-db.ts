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
  rmSync(dir, { recursive: true, force: true })
}

let current: string | undefined

/** Stand-in for next/headers: requests carry the session of the last signInAs(). */
export const headersMock = {
  cookies: async () => ({ get: (name: string) => (name === "faya_session" && current ? { value: current } : undefined) }),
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
  current = await signSession({ sub: id, email: "", name: roleKey, locale: "en", roles: [roleKey], perms: [] })
  return id
}

export function signOut(): void {
  current = undefined
}

export function jsonRequest(url: string, method = "GET", body?: unknown): Request {
  return new Request(new URL(url, "http://localhost:3000"), {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

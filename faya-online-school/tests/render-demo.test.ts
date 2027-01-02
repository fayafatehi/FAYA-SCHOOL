/**
 * The demo school on a public server (render.yaml): only with a private
 * password, only into an empty database, all of it or nothing, and never with
 * the logins on the sign-in page.
 */
import { createTestDatabase, removeTestDatabase, TEST_DATABASE_URL } from "./helpers/test-db"

import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"

import { verifyPassword } from "@/lib/auth/password"
import { DEMO_ACCOUNTS, DEMO_PASSWORD, demoLogins } from "@/lib/demo"
import { db } from "@/lib/prisma"

const APP = path.resolve(__dirname, "..")
const OWN = "a-private-one-4711"

const seed = (env: Record<string, string>) => run("prisma/seed.ts", env)

function run(file: string, env: Record<string, string>): string {
  try {
    return execFileSync(process.execPath, [path.join(APP, "node_modules/tsx/dist/cli.mjs"), "--tsconfig", path.join(APP, "tsconfig.json"), path.join(APP, file)], {
      // The throwaway folder: the seed writes its sample documents there.
      cwd: process.cwd(), env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL, NODE_ENV: "production", ...env }, encoding: "utf8", stdio: "pipe",
    })
  } catch (e) {
    return String((e as { stderr: string }).stderr)
  }
}

beforeAll(() => createTestDatabase(), 60_000)
afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})
afterEach(() => {
  delete process.env.FAYA_DEMO_LOGINS
  delete process.env.FAYA_DEMO_PASSWORD
})

it("refuses a missing, short or published password and saves nothing", async () => {
  expect(seed({ FAYA_DEMO_PASSWORD: OWN })).toContain("not for production")
  expect(seed({ FAYA_DEMO_SCHOOL: "1" })).toContain("needs 12 to 72 characters")
  expect(seed({ FAYA_DEMO_SCHOOL: "1", FAYA_DEMO_PASSWORD: "short" })).toContain("needs 12 to 72 characters")
  expect(seed({ FAYA_DEMO_SCHOOL: "1", FAYA_DEMO_PASSWORD: DEMO_PASSWORD })).toContain("public demo password")
  expect([await db.user.count(), await db.school.count()]).toEqual([0, 0])
}, 60_000)

it("leaves nothing behind when it breaks off half way", async () => {
  // The books come late, after the students and the money.
  await db.$executeRawUnsafe(`CREATE UNIQUE INDEX one_book_only ON "Book"("schoolId")`)
  expect(seed({ FAYA_DEMO_SCHOOL: "1", FAYA_DEMO_PASSWORD: OWN })).toMatch(/unique constraint/i)
  expect([await db.school.count(), await db.user.count(), await db.student.count(), await db.role.count()]).toEqual([0, 0, 0, 0])
  await db.$executeRawUnsafe(`DROP INDEX one_book_only`)
}, 60_000)

it("gives every demo user the private password, and a second run changes nothing", async () => {
  const env = { FAYA_DEMO_SCHOOL: "1", FAYA_DEMO_PASSWORD: OWN }
  expect(seed(env)).toContain("Seed complete")
  const hashes = (await db.user.findMany({ select: { passwordHash: true } })).map((u) => u.passwordHash)
  for (const hash of new Set(hashes)) {
    expect([await verifyPassword(OWN, hash), await verifyPassword(DEMO_PASSWORD, hash)]).toEqual([true, false])
  }
  const before = await db.user.findMany()
  expect(seed({ ...env, FAYA_DEMO_PASSWORD: "another-private-one" })).toContain("already has a school or users")
  expect(await db.user.findMany()).toEqual(before)
}, 60_000)

it("a changed variable reaches the demo users, unlocks them, and nobody else", async () => {
  const change = (password: string) => run("prisma/demo-password.ts", { FAYA_DEMO_SCHOOL: "1", FAYA_DEMO_PASSWORD: password })
  const works = async (email: string, password: string) => verifyPassword(password, (await db.user.findUniqueOrThrow({ where: { email } })).passwordHash)
  expect((await db.user.findMany({ select: { email: true } })).map((u) => u.email).sort()).toEqual([...DEMO_ACCOUNTS].sort())
  await db.user.create({ data: { email: "tester@faya.school", fullName: "Tester", searchName: "tester", passwordHash: "own" } })
  await db.user.update({ where: { email: "admin@faya.school" }, data: { failedAttempts: 5, lockedUntil: new Date(Date.now() + 900_000) } })

  expect(change(DEMO_PASSWORD)).toContain("public demo password")
  expect(change("short")).toContain("needs 12 to 72 characters")
  expect(await works("admin@faya.school", OWN)).toBe(true)

  // The line end came along with the paste.
  expect(change("another-private-one\n")).toContain("15 demo users")
  for (const email of DEMO_ACCOUNTS) expect(await works(email, "another-private-one")).toBe(true)
  expect(await db.user.findUnique({ where: { email: "admin@faya.school" } })).toMatchObject({ failedAttempts: 0, lockedUntil: null })
  expect((await db.user.findUnique({ where: { email: "tester@faya.school" } }))?.passwordHash).toBe("own")

  // A school from /setup, even with the same addresses in it.
  await db.school.updateMany({ data: { code: "MAIN" } })
  expect(change("a-third-private-one")).toContain("not the demo school")
  expect(await works("admin@faya.school", "another-private-one")).toBe(true)
}, 60_000)

it("never shows the logins of a demo with a password of its own", () => {
  process.env.FAYA_DEMO_LOGINS = "1"
  expect(demoLogins()?.password).toBe(DEMO_PASSWORD)
  process.env.FAYA_DEMO_PASSWORD = OWN
  expect(demoLogins()).toBeNull()
})

it("the blueprint builds main and holds no value of a secret", () => {
  const yaml = readFileSync(path.join(APP, "../render.yaml"), "utf8")
  expect(yaml).toMatch(/^ {4}branch: main$/m)
  for (const key of ["AUTH_SECRET", "SETUP_KEY", "FAYA_DEMO_PASSWORD"]) expect(yaml).toMatch(new RegExp(`- key: ${key}\\n\\s+generateValue: true`))
  expect(yaml).not.toContain("FAYA_DEMO_LOGINS")
})

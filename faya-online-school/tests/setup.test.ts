import "./helpers/test-db"
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { db } from "@/lib/prisma"
import { verifyPassword } from "@/lib/auth/password"
import { PERMISSIONS, ROLE_PERMISSIONS } from "@/lib/rbac"
import { POST } from "@/app/api/v1/setup/route"
import { createTestDatabase, jsonRequest, removeTestDatabase, TEST_DATABASE_URL } from "./helpers/test-db"

jest.mock("next/server", () => ({ ...jest.requireActual("next/server"), connection: async () => undefined }))
jest.mock("@/app/login/login-form", () => ({ LoginForm: () => null }))

const APP = path.resolve(__dirname, "..")
const KEY = "a-setup-key-for-tests-0001"
const FORM = {
  setupKey: KEY, schoolName: "My school", schoolNameAr: "مدرستي", firstGrade: 1, lastGrade: 6,
  fullName: "First Admin", email: "Owner@Example.com", password: "chosen-by-me-7", locale: "ar",
}

const setup = async (over: object = {}) => {
  const res = await POST(jsonRequest("/api/v1/setup", "POST", { ...FORM, ...over }))
  return { status: res.status, code: (await res.json()).error?.code }
}

/** Runs prisma/seed.ts as a person would, on the test database. */
function seed(env: Record<string, string> = {}): string {
  try {
    execFileSync(process.execPath, [path.join(APP, "node_modules/tsx/dist/cli.mjs"), "prisma/seed.ts"], {
      cwd: APP, env: { ...process.env, NODE_ENV: "development", DATABASE_URL: TEST_DATABASE_URL, ...env }, encoding: "utf8", stdio: "pipe",
    })
    return "ran"
  } catch (e) {
    return String((e as { stderr: string }).stderr)
  }
}

async function loginProps(): Promise<{ demo: unknown; notSetUp: boolean }> {
  const { default: LoginPage } = await import("@/app/login/page")
  const page = await LoginPage()
  return page.props.children.props
}

beforeAll(() => {
  createTestDatabase()
  process.env.SETUP_KEY = KEY
}, 60_000)
afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})
afterEach(() => {
  delete process.env.FAYA_DEMO_LOGINS
})

describe("before the school exists", () => {
  it("needs a setup key on the server and the same key in the form", async () => {
    delete process.env.SETUP_KEY
    expect(await setup()).toEqual({ status: 503, code: "SETUP_KEY_MISSING" })
    process.env.SETUP_KEY = "short"
    expect(await setup({ setupKey: "short" })).toEqual({ status: 503, code: "SETUP_KEY_MISSING" })
    process.env.SETUP_KEY = KEY
    expect(await setup({ setupKey: "something else entirely" })).toEqual({ status: 403, code: "WRONG_SETUP_KEY" })
    expect(await db.school.count()).toBe(0)
  })

  it("refuses a weak password and grades in the wrong order", async () => {
    for (const over of [{ password: "short1" }, { password: "onlyletters" }, { password: "Faya@2026" }, { firstGrade: 7, lastGrade: 3 }]) {
      expect((await setup(over)).status).toBe(422)
    }
    expect(await db.user.count()).toBe(0)
  })

  it("points the sign-in page to the setup", async () => {
    expect((await loginProps()).notSetUp).toBe(true)
  })

  it("does not add demo data in production", async () => {
    expect(seed({ NODE_ENV: "production" })).toContain("not for production")
    expect(await db.user.count()).toBe(0)
  }, 60_000)
})

describe("the first setup", () => {
  it("creates one school, the roles, the grades and one admin, however often it is sent", async () => {
    const results = await Promise.all([setup(), setup(), setup()])
    expect(results.filter((r) => r.status === 201)).toHaveLength(1)
    expect(await setup()).toEqual({ status: 409, code: "ALREADY_SET_UP" })

    expect(await db.school.findMany({ select: { name: true, nameAr: true } })).toEqual([{ name: "My school", nameAr: "مدرستي" }])
    expect((await db.gradeLevel.findMany({ orderBy: { level: "asc" } })).map((g) => g.level)).toEqual([1, 2, 3, 4, 5, 6])

    const users = await db.user.findMany({ include: { roles: { include: { role: true } } } })
    expect(users).toHaveLength(1)
    expect(users[0].email).toBe("owner@example.com")
    expect(users[0].roles.map((r) => r.role.key)).toEqual(["SUPER_ADMIN"])
    expect(await verifyPassword(FORM.password, users[0].passwordHash)).toBe(true)
  })

  it("gives each role its permissions", async () => {
    expect(await db.permission.count()).toBe(PERMISSIONS.length)
    const roles = await db.role.findMany({ include: { permissions: { include: { permission: true } } } })
    expect(roles.map((r) => r.key).sort()).toEqual(Object.keys(ROLE_PERMISSIONS).sort())
    for (const role of roles) {
      const expected = ROLE_PERMISSIONS[role.key]
      expect(role.permissions.map((p) => p.permission.key).sort()).toEqual(expected === "*" ? [] : [...expected].sort())
    }
  })
})

describe("once people use it", () => {
  it("keeps everything when someone runs the seed", async () => {
    const before = await db.user.findMany()
    expect(seed()).toContain("already has a school or users")
    expect(await db.user.findMany()).toEqual(before)
    expect(await db.gradeLevel.count()).toBe(6)
  }, 60_000)

  it("has no delete left in the seed", () => {
    expect(readFileSync(path.join(APP, "prisma/seed.ts"), "utf8")).not.toMatch(/deleteMany|\.delete\(/)
  })

  it("shows the demo logins only when the setting is on", async () => {
    expect(await loginProps()).toEqual({ demo: null, notSetUp: false })
    process.env.FAYA_DEMO_LOGINS = "1"
    expect((await loginProps()).demo).toMatchObject({ password: "Faya@2026", emails: expect.arrayContaining(["admin@faya.school"]) })
  })

  it("keeps the demo password out of the code sent to browsers", () => {
    const files = readdirSync(path.join(APP, "src"), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f))
    const shipped = files
      .map((f) => [f, readFileSync(path.join(APP, "src", f), "utf8")])
      .filter(([, code]) => /^["']use client["']/.test(code))
      .filter(([, code]) => code.includes("Faya@2026") || /^import (?!type)[^\n]*@\/lib\/demo/m.test(code))
    expect(shipped).toEqual([])
  })
})

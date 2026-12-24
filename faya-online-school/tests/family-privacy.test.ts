import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call, createSchool, getRoutes, OTHER, type TestSchool } from "./helpers/school"
import { db } from "@/lib/prisma"
import { canReadStudent, staffHasPermission, studentAccess } from "@/lib/student-access"

// One family must never see another family's child, whatever it asks for.

jest.setTimeout(120_000)

let s: TestSchool
const routes = getRoutes()
const route = (name: string) => {
  const found = routes.find((r) => r.route === name)
  if (!found) throw new Error(`no GET ${name}`)
  return found.GET
}

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

/** The other family's id for each kind of [id] route. A new one must be added here. */
function idFor(name: string): Record<string, string> {
  if (name.startsWith("students/")) return { id: s.other.studentId }
  if (name.startsWith("documents/")) return { id: s.other.documentId }
  if (name.startsWith("report-cards/")) return { id: s.other.cardId }
  if (name.startsWith("print/receipt")) return { id: s.other.paymentId }
  if (name.startsWith("assignments/")) return { id: s.assignmentId, studentId: s.other.studentId }
  if (name.startsWith("exams/")) return { id: s.examId }
  if (name.startsWith("courses/")) return { id: s.courseId }
  if (/^(discussions|staff|hr\/payroll-runs)\//.test(name)) return { id: "none", payslipId: "none" }
  if (name.startsWith("admissions/")) return { id: "none" } // staff-only; "none" is not an application
  if (name.startsWith("verify/")) return { code: "not-a-code" }
  if (name.startsWith("[...path]")) return { path: "x" }
  throw new Error(`Add an id for GET ${name} to this test`)
}

describe.each([["PARENT", () => s.own.parentUserId], ["STUDENT", () => s.own.studentUserId]] as const)("a %s", (role, user) => {
  it("gets nothing about another family from any GET route", async () => {
    await signInAs(role, user())
    const queries = [
      "",
      "?pageSize=100",
      `?studentId=${s.other.studentId}`,
      `?studentId=${s.other.studentId}&termId=${s.termId}&classRoomId=${s.classRoomId}&date=2026-12-01&month=2026-12`,
      `?classRoomId=${s.classRoomId}&date=2026-12-01&month=2026-12`,
      `?classId=${s.classRoomId}&search=${OTHER}&pageSize=100`,
      ...["invoices", "summary", "expenses", "fee-types"].map((kind) => `?kind=${kind}&pageSize=100`),
    ]
    expect(routes.length).toBeGreaterThan(60)
    const leaks: string[] = []
    for (const { route: name, GET } of routes) {
      const params = name.includes("[") ? idFor(name) : {}
      for (const query of queries) {
        const res = await call(GET, `/api/v1/${name}${query}`, { params })
        const echoed = res.text.replaceAll(`search=${OTHER}`, "")
        if (echoed.includes(OTHER) || res.text.includes(s.other.studentId)) leaks.push(`GET ${name}${query}`)
        if (res.status >= 500) leaks.push(`GET ${name}${query} answered ${res.status}`)
      }
    }
    expect(leaks).toEqual([])
  })
})

describe("a parent", () => {
  beforeEach(() => signInAs("PARENT", s.own.parentUserId))

  it("is refused when naming another family's child", async () => {
    const q = `?studentId=${s.other.studentId}`
    expect((await call(route("finance/statements"), `/x${q}`)).status).toBe(403)
    expect((await call(route("finance"), `/x${q}`)).status).toBe(403)
    expect((await call(route("students/[id]"), "/x", { params: { id: s.other.studentId } })).status).toBe(403)
    expect((await call(route("print/receipt/[id]"), "/x", { params: { id: s.other.paymentId } })).status).toBe(403)
    expect((await call(route("attendance/sessions"), `/x?classRoomId=${s.otherClassId}&date=2026-12-01`)).status).toBe(403)
  })

  it("does not see the school's income and expenses", async () => {
    for (const kind of ["summary", "expenses"]) expect((await call(route("finance"), `/x?kind=${kind}`)).status).toBe(403)
  })

  it("still sees their own child everywhere", async () => {
    const q = `?studentId=${s.own.studentId}&classRoomId=${s.classRoomId}&date=2026-12-01&month=2026-12&termId=${s.termId}`
    for (const name of ["attendance/summary", "attendance/sessions", "finance", "finance/statements", "finance/refunds", "online-payments/intents", "grades", "report-cards", "students", "portal/fees"]) {
      const res = await call(route(name), `/x${q}`)
      expect([name, res.status, res.text.includes("OWN")]).toEqual([name, 200, true])
    }
    for (const [name, id] of [["students/[id]", s.own.studentId], ["students/[id]/documents", s.own.studentId], ["report-cards/[id]", s.own.cardId], ["print/receipt/[id]", s.own.paymentId]]) {
      expect([name, (await call(route(name), "/x", { params: { id } })).status]).toEqual([name, 200])
    }
  })
})

describe("staff", () => {
  it("keep reading every student their role allows", async () => {
    await signInAs("ACCOUNTANT")
    for (const name of ["finance", "finance/refunds", "online-payments/intents", "students"]) {
      expect([name, (await call(route(name), "/x")).text.includes(OTHER)]).toEqual([name, true])
    }
    expect((await call(route("finance"), "/x?kind=summary")).status).toBe(200)
    await signInAs("SCHOOL_ADMIN")
    expect((await call(route("attendance/summary"), "/x?month=2026-12")).text).toContain(OTHER)
  })

  it("a parent who also works here keeps both, one permission at a time", async () => {
    const both = { sub: s.own.parentUserId, roles: ["PARENT", "LIBRARIAN"] }
    expect(await studentAccess(both, "students:read")).toEqual({ all: true })
    const fees = await studentAccess(both, "finance:read")
    expect(canReadStudent(fees, s.own.studentId)).toBe(true)
    expect(canReadStudent(fees, s.other.studentId)).toBe(false)
    expect(staffHasPermission(["PARENT", "STUDENT"], "students:read")).toBe(false)
  })
})

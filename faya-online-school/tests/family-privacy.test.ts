import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call, createSchool, getRoutes, DAY, OTHER, type TestSchool } from "./helpers/school"
import { POST as portfolioPOST, } from "@/app/api/v1/students/[id]/portfolio/route"
import { PATCH as portfolioPATCH, DELETE as portfolioDELETE } from "@/app/api/v1/students/[id]/portfolio/[itemId]/route"
import { POST as portfolioCommentsPOST } from "@/app/api/v1/students/[id]/portfolio/[itemId]/comments/route"
import { PATCH as guardiansPATCH } from "@/app/api/v1/students/[id]/guardians/route"
import { db } from "@/lib/prisma"
import { canReadStudent, staffHasPermission, studentAccess } from "@/lib/student-access"

// One family must never see another family's child, whatever it asks for.

jest.setTimeout(120_000)

let s: TestSchool
// The second child of the blocked guardian, created in the S2 beforeAll.
let s2siblingId = ""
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
  if (name.startsWith("students/")) {
    // The portfolio item surfaces need the item id of the OTHER family.
    return name.includes("[itemId]") ? { id: s.other.studentId, itemId: s.other.portfolioItemId } : { id: s.other.studentId }
  }
  if (name.startsWith("documents/")) return { id: s.other.documentId }
  if (name.startsWith("report-cards/")) return { id: s.other.cardId }
  if (name.startsWith("print/receipt")) return { id: s.other.paymentId }
  if (name.startsWith("assignments/")) return { id: s.assignmentId, studentId: s.other.studentId }
  if (name.startsWith("exams/")) return { id: s.examId }
  if (name.startsWith("courses/")) return { id: s.courseId }
  if (name.startsWith("lesson-plans/[id]")) return { id: "none" } // C8: plans belong to teachers; "none" is not a plan
  if (/^(discussions|staff|hr\/payroll-runs)\//.test(name)) return { id: "none", payslipId: "none" }
  if (name.startsWith("admissions/")) return { id: "none" } // staff-only; "none" is not an application
  if (name.startsWith("import/")) return { kind: "classes" } // T3: staff-only; a family holds none of the five permissions
  if (name.startsWith("concerns/")) return { id: s.other.concernId } // K1: the other family's report must be invisible
  if (name.startsWith("consents/")) return { studentId: s.other.studentId } // K2: another family's consent state (the route's param is studentId)
  if (name.startsWith("transport/students/")) return { id: s.other.studentId } // K5: another child's pickup list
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

describe("C5 — the portfolio surfaces follow the same privacy rule", () => {
  const list = (studentId: string) => call(route("students/[id]/portfolio"), `/x/${studentId}`, { params: { id: studentId } })
  const comments = (studentId: string, itemId: string) =>
    call(route("students/[id]/portfolio/[itemId]/comments"), `/x/${studentId}/${itemId}/comments`, { params: { id: studentId, itemId } })
  const file = (studentId: string, itemId: string) =>
    call(route("students/[id]/portfolio/[itemId]/file"), `/x/${studentId}/${itemId}/file`, { params: { id: studentId, itemId } })
  const patchItem = (studentId: string, itemId: string) =>
    call(portfolioPATCH, `/x/${studentId}/${itemId}`, { method: "PATCH", params: { id: studentId, itemId }, body: { title: "Hijack" } })
  const deleteItem = (studentId: string, itemId: string) =>
    call(portfolioDELETE, `/x/${studentId}/${itemId}`, { method: "DELETE", params: { id: studentId, itemId } })
  const postComment = (studentId: string, itemId: string) =>
    call(portfolioCommentsPOST, `/x/${studentId}/${itemId}/comments`, { method: "POST", params: { id: studentId, itemId }, body: { body: "Nope" } })

  it.each([
    ["the other family's parent", () => signInAs("PARENT", s.other.parentUserId)],
    ["the other family's student", () => signInAs("STUDENT", s.other.studentUserId)],
    ["a teacher of another class", () => signInAs("TEACHER", s.teacherB.userId)],
    ["an accountant", () => signInAs("ACCOUNTANT")],
    ["a librarian", () => signInAs("LIBRARIAN")],
    ["an admissions officer", () => signInAs("ADMISSION_OFFICER")],
  ])("%s is refused the list, the item, a comment and the file of another family", async (_who, signIn) => {
    await signIn()
    for (const [surface, res] of [
      ["list", await list(s.own.studentId)],
      ["item patch", await patchItem(s.own.studentId, s.own.portfolioItemId)],
      ["item delete", await deleteItem(s.own.studentId, s.own.portfolioItemId)],
      ["comments", await comments(s.own.studentId, s.own.portfolioItemId)],
      ["comment post", await postComment(s.own.studentId, s.own.portfolioItemId)],
      ["file", await file(s.own.studentId, s.own.portfolioItemId)],
    ] as const) {
      expect([surface, res.status]).toEqual([surface, 403])
    }
  })

  it("the own family reads their own list, comments and file; a stranger's badge stays hidden", async () => {
    await signInAs("PARENT", s.own.parentUserId)
    const ownList = await list(s.own.studentId)
    expect(ownList.status).toBe(200)
    expect(ownList.text).toContain("OWN")
    expect((await comments(s.own.studentId, s.own.portfolioItemId)).status).toBe(200)
    const ownFile = await file(s.own.studentId, s.own.portfolioItemId)
    expect(ownFile.status).toBe(200)
    expect(ownFile.text).toContain("Portfolio file OWN")
    // The other family's badge and portfolio never appear in any own answer.
    const achievements = await call(route("assistant/achievements"), "/x")
    expect(achievements.status).toBe(200)
    expect(achievements.text).not.toContain(OTHER)
  })

  it("a teacher of the student's current class reads, adds, comments — and changes/deletes only their own item", async () => {
    await signInAs("TEACHER", s.teacherA.userId)
    expect((await list(s.own.studentId)).status).toBe(200)
    // A comment lands.
    const comment = await postComment(s.own.studentId, s.own.portfolioItemId)
    expect(comment.status).toBe(201)
    // The teacher did NOT add the family's item — no change, no delete.
    expect((await patchItem(s.own.studentId, s.own.portfolioItemId)).status).toBe(403)
    expect((await deleteItem(s.own.studentId, s.own.portfolioItemId)).status).toBe(403)

    // The teacher adds their OWN item (multipart, with a file) — then can
    // change and delete exactly that one.
    const form = new FormData()
    form.set("kind", "PROJECT")
    form.set("title", "Teacher's own note")
    form.set("description", "From the homeroom teacher")
    form.set("date", "2026-12-01")
    const add = await portfolioPOST(
      new Request(new URL(`/api/v1/students/${s.own.studentId}/portfolio`, "http://localhost:3000"), { method: "POST", body: form }),
      { params: Promise.resolve({ id: s.own.studentId }) as never }
    )
    expect(add.status).toBe(201)
    const addedId = (JSON.parse(await add.text()).data as { id: string }).id
    const patched = await patchItem(s.own.studentId, addedId)
    expect(patched.status).toBe(200)
    const deleted = await deleteItem(s.own.studentId, addedId)
    expect(deleted.status).toBe(200)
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

describe("S2 — a guardian blocked from their child", () => {
  const blockPatch = async () => {
    // Staff block the other family's guardian from their child through the
    // real route. On e3f76dc the PATCH answers 200 but cannot block — the
    // sweeps below then fail because the child is still readable, which IS
    // the fault (the school has no way to stop a guardian from reading).
    await signInAs("SCHOOL_ADMIN")
    return call(guardiansPATCH, "/x", {
      method: "PATCH",
      params: { id: s.other.studentId },
      body: { guardianId: s.other.guardianId, accessBlocked: true, blockedReason: "Recorded on the link only — never in the audit log" },
    })
  }

  beforeAll(async () => {
    await blockPatch()
    // A second child of the same guardian, NOT blocked (enroll-style link
    // creation must never remove the block or inherit it).
    const student = await db.student.create({
      data: {
        schoolId: s.schoolId,
        studentNo: "NO-ZSIB",
        fullName: "ZSIBLING",
        fullNameAr: "ZSIBLING",
        gender: "FEMALE",
        dateOfBirth: DAY,
        currentClassRoomId: s.classRoomId,
      },
    })
    await db.enrollment.create({ data: { studentId: student.id, classRoomId: s.classRoomId, academicYearId: s.yearId } })
    await db.studentGuardian.create({ data: { studentId: student.id, guardianId: s.other.guardianId, isPrimary: false } })
    s2siblingId = student.id
  })

  it("their blocked child disappears from every GET route, with no message about a block", async () => {
    await signInAs("PARENT", s.other.parentUserId)
    const queries = [
      "",
      "?pageSize=100",
      `?studentId=${s.other.studentId}`,
      `?studentId=${s.other.studentId}&termId=${s.termId}&classRoomId=${s.classRoomId}&date=2026-12-01&month=2026-12`,
      `?classRoomId=${s.classRoomId}&date=2026-12-01&month=2026-12`,
      `?classId=${s.classRoomId}&search=${OTHER}&pageSize=100`,
      ...["invoices", "summary", "expenses", "fee-types"].map((kind) => `?kind=${kind}&pageSize=100`),
    ]
    const leaks: string[] = []
    for (const { route: name, GET } of routes) {
      const params = name.includes("[") ? idFor(name) : {}
      for (const query of queries) {
        const res = await call(GET, `/api/v1/${name}${query}`, { params })
        const echoed = res.text.replaceAll(`search=${OTHER}`, "")
        if (echoed.includes(OTHER) || res.text.includes(s.other.studentId)) leaks.push(`GET ${name}${query} returned data about the blocked child`)
        if (res.status === 200 && /block|محظور|إيقاف الوصول/i.test(res.text)) leaks.push(`GET ${name}${query} tells the family about the block`)
        if (res.status >= 500) leaks.push(`GET ${name}${query} answered ${res.status}`)
      }
    }
    expect(leaks).toEqual([])
  })

  it("portal/summary answers 200 with an empty children list — the child just disappears", async () => {
    await signInAs("PARENT", s.other.parentUserId)
    const res = await call(route("portal/summary"), "/x")
    expect([res.status, res.text.includes(s.other.studentId)]).toEqual([200, false])
    expect(/block|محظور|إيقاف/i.test(res.text)).toBe(false)
  })

  it("another child who is not blocked still reaches the same guardian", async () => {
    await signInAs("PARENT", s.other.parentUserId)
    expect((await call(route("students/[id]"), "/x", { params: { id: s2siblingId } })).status).toBe(200)
    const summary = await call(route("portal/summary"), "/x")
    expect(summary.text).toContain("ZSIBLING")
    expect(summary.text).not.toContain(s.other.studentId)
    // The blocked child itself stays refused.
    expect((await call(route("students/[id]"), "/x", { params: { id: s.other.studentId } })).status).toBe(403)
  })

  it("custody is only a note: writing SOLE custody changes nothing about the block", async () => {
    await signInAs("SCHOOL_ADMIN")
    expect((await call(guardiansPATCH, "/x", { method: "PATCH", params: { id: s.other.studentId }, body: { guardianId: s.other.guardianId, custody: "SOLE" } })).status).toBe(200)
    await signInAs("PARENT", s.other.parentUserId)
    expect((await call(route("portal/summary"), "/x")).text).not.toContain(s.other.studentId)
    expect((await call(route("students/[id]"), "/x", { params: { id: s.other.studentId } })).status).toBe(403)
  })

  it("a guardians:read viewer sees THAT the guardian is blocked but not the reason; guardians:manage sees the reason", async () => {
    await signInAs("TEACHER", s.teacherA.userId)
    const asTeacher = await call(route("students/[id]"), "/x", { params: { id: s.other.studentId } })
    expect([asTeacher.status, asTeacher.data.guardians[0].accessBlocked]).toEqual([200, true])
    expect(asTeacher.data.guardians[0].blockedReason).toBeNull()

    await signInAs("SCHOOL_ADMIN")
    const asAdmin = await call(route("students/[id]"), "/x", { params: { id: s.other.studentId } })
    expect(asAdmin.data.guardians[0].accessBlocked).toBe(true)
    expect(asAdmin.data.guardians[0].blockedReason).toContain("Recorded on the link only")
  })
})

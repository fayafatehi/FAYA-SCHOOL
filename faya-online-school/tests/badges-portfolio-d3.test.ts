// D3 — badges follow the portfolio access model, the definitions catalog is
// open to portal admins and teachers (a teacher who is also a parent can
// still give badges), a principal gives and takes back badges by the API,
// families see the comments on portfolio items, a student edits and deletes
// what THEY added (the stored file goes with a delete, but only a safe
// pf-name, and a missing file never blocks), the admin add form's API refuses
// every time, and syncSchoolBadges survives 3,000 students by scoping the
// school instead of carrying an id list.

import { createTestDatabase, headersMock, removeTestDatabase, withSession } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { signSession } from "@/lib/auth/session"
import { writeFile, mkdtemp, readFile } from "fs/promises"
import os from "os"
import path from "path"
import { GET as studentBadgesGet, POST as awardBadge } from "@/app/api/v1/students/[id]/badges/route"
import { DELETE as revokeBadge } from "@/app/api/v1/students/[id]/badges/[badgeId]/route"
import { GET as definitionsGet } from "@/app/api/v1/badges/definitions/route"
import { GET as familyAchievements } from "@/app/api/v1/assistant/achievements/route"
import { POST as addPortfolio } from "@/app/api/v1/students/[id]/portfolio/route"
import { PATCH as editPortfolio, DELETE as deletePortfolio } from "@/app/api/v1/students/[id]/portfolio/[itemId]/route"
import { POST as addComment } from "@/app/api/v1/students/[id]/portfolio/[itemId]/comments/route"
import { syncSchoolBadges } from "@/lib/badges"

jest.setTimeout(180_000)

const DAY = new Date("2026-12-01T00:00:00")

let schoolId: string
let studentId = ""
let studentUserId = ""
let ownTeacherUserId = ""
let otherTeacherUserId = ""
let adminUserId = ""
let principalUserId = ""
let parentUserId = ""
let badgeDefinitionId = ""
const UPLOAD_ROOT = path.join(process.cwd(), ".data", "uploads")

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
const params = (p: Record<string, string>) => ({ params: Promise.resolve(p) }) as never

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { id: "school", name: "D3 school", nameAr: "مدرسة D3", code: "D3" } })
  schoolId = school.id
  await db.gradeLevel.create({ data: { id: "g1", schoolId, level: 1, name: "Grade 1", nameAr: "الصف 1" } })
  await db.gradeLevel.create({ data: { id: "g2", schoolId, level: 2, name: "Grade 2", nameAr: "الصف 2" } })
  await db.academicYear.create({ data: { id: "year", schoolId, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } })
  const [classA, classB] = await Promise.all([
    db.classRoom.create({ data: { schoolId, academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A" } }),
    db.classRoom.create({ data: { schoolId, academicYearId: "year", gradeLevelId: "g2", name: "Grade 2 - B", nameAr: "الصف 2 - ب", section: "B" } }),
  ])
  const subject = await db.subject.create({ data: { schoolId, code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })

  // People. Employees for the two teachers; the rest are plain users. The
  // guard resolves roles from the DATABASE, so the role keys must be the real
  // ones (STUDENT, TEACHER, PARENT, SCHOOL_ADMIN, PRINCIPAL, …).
  const mkEmployee = async (no: string, name: string) =>
    db.employee.create({ data: { schoolId, employeeNo: no, fullName: name, position: "Teacher", hireDate: DAY, isTeacher: true } })
  const [ownTeacher, otherTeacher] = await Promise.all([mkEmployee("T1", "Own Teacher"), mkEmployee("T2", "Other Teacher")])
  const roleOf = async (key: string) => db.role.upsert({ where: { key }, update: {}, create: { key, name: key, nameAr: key } })
  const mkUser = async (email: string, roleKeys: string[], fullName: string) => {
    const roles = []
    for (const key of roleKeys) roles.push(await roleOf(key))
    return db.user.create({ data: { email, passwordHash: "x", fullName, roles: { create: roles.map((r) => ({ roleId: r.id })) } } })
  }
  const ownTeacherUser = await mkUser("own-teacher@d3.test", ["TEACHER", "PARENT"], "Own Teacher")
  await db.employee.update({ where: { id: ownTeacher.id }, data: { userId: ownTeacherUser.id } })
  ownTeacherUserId = ownTeacherUser.id
  const otherTeacherUser = await mkUser("other-teacher@d3.test", ["TEACHER"], "Other Teacher")
  await db.employee.update({ where: { id: otherTeacher.id }, data: { userId: otherTeacherUser.id } })
  otherTeacherUserId = otherTeacherUser.id
  await db.classSubject.create({ data: { classRoomId: classA.id, subjectId: subject.id, teacherId: ownTeacher.id } })
  await db.classSubject.create({ data: { classRoomId: classB.id, subjectId: subject.id, teacherId: otherTeacher.id } })

  studentUserId = (await mkUser("student@d3.test", ["STUDENT"], "Student One")).id
  const student = await db.student.create({
    data: { schoolId, userId: studentUserId, studentNo: "D3-1", fullName: "Student One", fullNameAr: "طالب واحد", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: classA.id },
  })
  studentId = student.id

  adminUserId = (await mkUser("admin@d3.test", ["SCHOOL_ADMIN"], "School Admin")).id
  principalUserId = (await mkUser("principal@d3.test", ["PRINCIPAL"], "Principal")).id
  parentUserId = (await mkUser("parent@d3.test", ["PARENT"], "Guardian One")).id
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "Guardian One", fullNameAr: "ولي واحد", relationship: "FATHER", phone: "0777000000" } })
  await db.studentGuardian.create({ data: { studentId, guardianId: guardian.id, isPrimary: true } })

  const badge = await db.badgeDefinition.create({
    data: { schoolId, code: "D3_MANUAL", name: "Kind helper", nameAr: "مساعد لطيف", icon: "🌟", color: "#f59e0b", rule: null, threshold: null },
  })
  badgeDefinitionId = badge.id
})

afterAll(async () => {
  // D4 — uploads this suite wrote are runtime artifacts: remove every pf-*
  // file (the tracked seed documents are seed-doc-*, never pf-*).
  const { readdir, unlink } = await import("fs/promises")
  try {
    for (const f of await readdir(path.join(process.cwd(), ".data", "uploads"))) {
      if (f.startsWith("pf-")) await unlink(path.join(process.cwd(), ".data", "uploads", f)).catch(() => {})
    }
  } catch {}
  await db.$disconnect()
  removeTestDatabase()
})

describe("D3 — reading a student's badges follows the portfolio rule", () => {
  it("an accountant, a librarian, an admissions officer and a teacher of another class are refused", async () => {
    const others: string[] = []
    for (const key of ["ACCOUNTANT", "LIBRARIAN", "ADMISSION_OFFICER"]) {
      const role = await db.role.upsert({ where: { key }, update: {}, create: { key, name: key, nameAr: key } })
      const user = await db.user.create({ data: { email: `${key.toLowerCase()}-x@d3.test`, passwordHash: "x", fullName: key, roles: { create: { roleId: role.id } } } })
      others.push(user.id)
    }
    for (const userId of [...others, otherTeacherUserId]) {
      const token = await signSession({ sub: userId, email: "", name: "staff", locale: "en", roles: ["STAFF"], perms: ["students:read"] })
      const res = await withSession(token, () => studentBadgesGet(req("GET"), params({ id: studentId })))
      expect(res.status).toBe(403)
    }
  })

  it("the student, the guardian, the own teacher and an admin may read", async () => {
    const cases: { userId: string; roles: string[] }[] = [
      { userId: studentUserId, roles: ["STUDENT"] },
      { userId: parentUserId, roles: ["PARENT"] },
      { userId: ownTeacherUserId, roles: ["TEACHER"] },
      { userId: adminUserId, roles: ["SCHOOL_ADMIN"] },
    ]
    for (const c of cases) {
      const token = await signSession({ sub: c.userId, email: "", name: "viewer", locale: "en", roles: c.roles, perms: [] })
      const res = await withSession(token, () => studentBadgesGet(req("GET"), params({ id: studentId })))
      expect(res.status).toBe(200)
    }
  })
})

describe("D3 — the badge definitions catalog", () => {
  it("a teacher (even one who is also a parent) and a principal may list; an accountant, a student and a parent are refused", async () => {
    // A teacher whose session ALSO carries the PARENT role — the old rule
    // banned everyone with PARENT and broke exactly this person.
    const token = await signSession({ sub: ownTeacherUserId, email: "", name: "teacher-parent", locale: "en", roles: ["TEACHER", "PARENT"], perms: [] })
    expect((await withSession(token, () => definitionsGet(req("GET")))).status).toBe(200)

    const principalToken = await signSession({ sub: principalUserId, email: "", name: "principal", locale: "en", roles: ["PRINCIPAL"], perms: [] })
    expect((await withSession(principalToken, () => definitionsGet(req("GET")))).status).toBe(200)

    const accountantUser = await db.user.findFirst({ where: { email: { startsWith: "accountant" } } })
    const accountantToken = await signSession({ sub: accountantUser!.id, email: "", name: "accountant", locale: "en", roles: ["ACCOUNTANT"], perms: ["students:read"] })
    expect((await withSession(accountantToken, () => definitionsGet(req("GET")))).status).toBe(403)

    const studentToken = await signSession({ sub: studentUserId, email: "", name: "student", locale: "en", roles: ["STUDENT"], perms: [] })
    expect((await withSession(studentToken, () => definitionsGet(req("GET")))).status).toBe(403)

    const parentToken = await signSession({ sub: parentUserId, email: "", name: "parent", locale: "en", roles: ["PARENT"], perms: [] })
    expect((await withSession(parentToken, () => definitionsGet(req("GET")))).status).toBe(403)
  })
})

describe("D3 — a principal gives and takes back badges by the API", () => {
  it("awards with a reason, takes back, and the row stays", async () => {
    const principalToken = await signSession({ sub: principalUserId, email: "", name: "principal", locale: "en", roles: ["PRINCIPAL"], perms: [] })
    const awarded = await withSession(principalToken, () =>
      awardBadge(req("POST", { badgeId: badgeDefinitionId, note: "Outstanding kindness" }), params({ id: studentId }))
    )
    expect(awarded.status).toBe(201)

    // The student now sees the badge.
    const studentToken = await signSession({ sub: studentUserId, email: "", name: "student", locale: "en", roles: ["STUDENT"], perms: [] })
    const list = await withSession(studentToken, () => studentBadgesGet(req("GET"), params({ id: studentId })))
    expect(list.status).toBe(200)
    const items = ((await list.json()) as { data: { items: { badge: { code: string } }[] } }).data.items
    expect(items.some((b) => b.badge.code === "D3_MANUAL")).toBe(true)

    const revoked = await withSession(principalToken, () => revokeBadge(req("DELETE"), params({ id: studentId, badgeId: badgeDefinitionId })))
    expect(revoked.status).toBe(200)

    // The row STAYS (revokedAt set) so a sync never re-awards it silently.
    const row = await db.studentBadge.findUnique({ where: { studentId_badgeId: { studentId, badgeId: badgeDefinitionId } } })
    expect(row).not.toBeNull()
    expect(row!.revokedAt).not.toBeNull()
    // And the student no longer sees it.
    const after = await withSession(studentToken, () => studentBadgesGet(req("GET"), params({ id: studentId })))
    const itemsAfter = ((await after.json()) as { data: { items: { badge: { code: string } }[] } }).data.items
    expect(itemsAfter.some((b) => b.badge.code === "D3_MANUAL")).toBe(false)
  })
})

describe("D3 — the family sees the comments; the student edits and deletes their own work", () => {
  let createdItemId = ""

  it("the student adds an item with a file through the API", async () => {
    const studentToken = await signSession({ sub: studentUserId, email: "", name: "student", locale: "en", roles: ["STUDENT"], perms: [] })
    const form = new FormData()
    form.set("kind", "PROJECT")
    form.set("title", "My robot")
    form.set("description", "Made of boxes")
    form.set("date", "2026-12-20")
    form.set("file", new File(["robot drawing"], "robot.txt", { type: "text/plain" }))
    const created = await withSession(studentToken, () =>
      addPortfolio(new Request("http://localhost/x", { method: "POST", body: form }), params({ id: studentId }))
    )
    expect(created.status).toBe(201)
    const items = await db.portfolioItem.findMany({ where: { studentId } })
    createdItemId = items[items.length - 1].id
    // The upload flow stored the file under its own safe pf- name...
    const row = await db.portfolioItem.findUnique({ where: { id: createdItemId } })
    expect(path.basename(row!.fileUrl!)).toMatch(/^pf-[0-9a-z-]+\.txt$/)
    // ...and the file really is on disk with the content the screen sent.
    expect(await readFile(row!.fileUrl!, "utf8")).toBe("robot drawing")
  })

  it("a teacher's comment is visible to the student and the parent with author and date; the student cannot comment", async () => {
    const teacherToken = await signSession({ sub: ownTeacherUserId, email: "", name: "own teacher", locale: "en", roles: ["TEACHER"], perms: [] })
    const comment = await withSession(teacherToken, () =>
      addComment(req("POST", { body: "Wonderful work!" }), params({ id: studentId, itemId: createdItemId }))
    )
    expect(comment.status).toBe(201)

    const studentToken = await signSession({ sub: studentUserId, email: "", name: "student", locale: "en", roles: ["STUDENT"], perms: [] })
    const studentDenied = await withSession(studentToken, () =>
      addComment(req("POST", { body: "no" }), params({ id: studentId, itemId: createdItemId }))
    )
    expect(studentDenied.status).toBe(403)

    const family = await withSession(studentToken, () => familyAchievements(req("GET")))
    expect(family.status).toBe(200)
    const payload = (await family.json()) as { data: { students: { portfolio: { id: string; canModify: boolean; comments: { body: string; createdAt: string; authorName: string }[] }[] }[] } }
    const item = payload.data.students[0].portfolio.find((p) => p.id === createdItemId)!
    expect(item.canModify).toBe(true)
    expect(item.comments).toHaveLength(1)
    expect(item.comments[0].body).toBe("Wonderful work!")
    expect(item.comments[0].authorName).toContain("Own Teacher")
    expect(item.comments[0].createdAt).toBeTruthy()

    const parentToken = await signSession({ sub: parentUserId, email: "", name: "parent", locale: "en", roles: ["PARENT"], perms: [] })
    const familyParent = await withSession(parentToken, () => familyAchievements(req("GET")))
    const parentPayload = (await familyParent.json()) as { data: { role: string; students: { portfolio: { id: string; canModify: boolean; comments: unknown[] }[] }[] } }
    expect(parentPayload.data.role).toBe("PARENT")
    const parentItem = parentPayload.data.students[0].portfolio.find((p) => p.id === createdItemId)!
    expect(parentItem.canModify).toBe(false)
    expect(parentItem.comments).toHaveLength(1)
  })

  it("the student edits their own item", async () => {
    const studentToken = await signSession({ sub: studentUserId, email: "", name: "student", locale: "en", roles: ["STUDENT"], perms: [] })
    const edited = await withSession(studentToken, () =>
      editPortfolio(req("PATCH", { title: "My robot v2", description: "With wheels" }), params({ id: studentId, itemId: createdItemId }))
    )
    expect(edited.status).toBe(200)
    const row = await db.portfolioItem.findUnique({ where: { id: createdItemId } })
    expect(row!.title).toBe("My robot v2")
  })

  it("deleting the item removes its file; a second delete of a fileless item still works", async () => {
    const row = await db.portfolioItem.findUnique({ where: { id: createdItemId } })
    const stored = path.basename(row!.fileUrl!)
    expect(await readFile(path.join(UPLOAD_ROOT, stored), "utf8")).toBe("robot drawing")

    const studentToken = await signSession({ sub: studentUserId, email: "", name: "student", locale: "en", roles: ["STUDENT"], perms: [] })
    const deleted = await withSession(studentToken, () => deletePortfolio(req("DELETE"), params({ id: studentId, itemId: createdItemId })))
    expect(deleted.status).toBe(200)
    expect(await db.portfolioItem.findUnique({ where: { id: createdItemId } })).toBeNull()
    // The file is gone from disk.
    expect(await readFile(path.join(UPLOAD_ROOT, stored)).catch(() => "GONE")).toBe("GONE")

    // An item whose file is already gone deletes fine (no 500 from unlink).
    const item2 = await db.portfolioItem.create({
      data: { studentId, kind: "OTHER", title: "no file", date: new Date("2026-12-01T00:00:00.000Z"), createdById: studentUserId, fileUrl: path.join(UPLOAD_ROOT, "pf-missing-d3.txt") },
    })
    const deleted2 = await withSession(studentToken, () => deletePortfolio(req("DELETE"), params({ id: studentId, itemId: item2.id })))
    expect(deleted2.status).toBe(200)
  })

  it("an UNSAFE file reference is never touched on disk", async () => {
    const scratch = await mkdtemp(path.join(os.tmpdir(), "d3-unsafe-"))
    const outside = path.join(scratch, "keep-me.txt")
    await writeFile(outside, "must survive")
    const item = await db.portfolioItem.create({
      data: { studentId, kind: "OTHER", title: "unsafe ref", date: new Date("2026-12-01T00:00:00.000Z"), createdById: studentUserId, fileUrl: outside },
    })
    const adminToken = await signSession({ sub: adminUserId, email: "", name: "admin", locale: "en", roles: ["SCHOOL_ADMIN"], perms: [] })
    const deleted = await withSession(adminToken, () => deletePortfolio(req("DELETE"), params({ id: studentId, itemId: item.id })))
    expect(deleted.status).toBe(200)
    // The item row is gone but the OUTSIDE file survives the safe-name check.
    expect(await readFile(outside, "utf8")).toBe("must survive")
    const { rm } = await import("fs/promises")
    await rm(scratch, { recursive: true, force: true })
  })

  it("a portal admin adds nothing (the API refuses every time) but comments; their comment shows for the family", async () => {
    const adminToken = await signSession({ sub: adminUserId, email: "", name: "admin", locale: "en", roles: ["SCHOOL_ADMIN"], perms: [] })
    const form = new FormData()
    form.set("kind", "OTHER")
    form.set("title", "Admin attempt")
    form.set("date", "2026-12-20")
    const denied = await withSession(adminToken, () =>
      addPortfolio(new Request("http://localhost/x", { method: "POST", body: form }), params({ id: studentId }))
    )
    expect(denied.status).toBe(403)
    expect(await db.portfolioItem.count({ where: { studentId, title: "Admin attempt" } })).toBe(0)

    // The admin adds an item row as a teacher would be impossible — for the
    // comment test, the OWN teacher adds one and the admin comments on it.
    const teacherToken = await signSession({ sub: ownTeacherUserId, email: "", name: "own teacher", locale: "en", roles: ["TEACHER"], perms: [] })
    const tform = new FormData()
    tform.set("kind", "CERTIFICATE")
    tform.set("title", "Science fair")
    tform.set("date", "2026-12-21")
    const created = await withSession(teacherToken, () =>
      addPortfolio(new Request("http://localhost/x", { method: "POST", body: tform }), params({ id: studentId }))
    )
    expect(created.status).toBe(201)
    const row = await db.portfolioItem.findFirstOrThrow({ where: { studentId, title: "Science fair" } })
    const adminComment = await withSession(adminToken, () =>
      addComment(req("POST", { body: "Congratulations from the school!" }), params({ id: studentId, itemId: row.id }))
    )
    expect(adminComment.status).toBe(201)

    const studentToken = await signSession({ sub: studentUserId, email: "", name: "student", locale: "en", roles: ["STUDENT"], perms: [] })
    const family = await withSession(studentToken, () => familyAchievements(req("GET")))
    const payload = (await family.json()) as { data: { students: { portfolio: { title: string; canModify: boolean; comments: { body: string }[] }[] }[] } }
    const item = payload.data.students[0].portfolio.find((p) => p.title === "Science fair")!
    expect(item.canModify).toBe(false) // the teacher added it, not the student
    expect(item.comments[0].body).toBe("Congratulations from the school!")
  })
})

describe("D3 — syncSchoolBadges with 3,000 students", () => {
  it("scopes by the school instead of an id list and still awards", async () => {
    // 3,000 ACTIVE students — the old queries carried all 3,000 ids in an
    // `in` list and SQLite died with "Query parameter limit exceeded".
    const rows = Array.from({ length: 3000 }, (_, i) => ({
      schoolId,
      studentNo: `SYNC-${i}`,
      fullName: `Sync Student ${i}`,
      gender: "MALE" as const,
      dateOfBirth: DAY,
      status: "ACTIVE" as const,
    }))
    await db.student.createMany({ data: rows })
    expect(await db.student.count({ where: { schoolId, status: "ACTIVE" } })).toBeGreaterThanOrEqual(3000)

    // One qualifying loan: LIBRARY_LOANS ≥ 1 for one student.
    const one = await db.student.findFirstOrThrow({ where: { studentNo: "SYNC-7" } })
    const book = await db.book.create({ data: { schoolId, isbn: `D3-${Date.now()}`, title: "Badge book", author: "A", copiesTotal: 5, copiesAvailable: 5 } })
    await db.bookLoan.create({ data: { studentId: one.id, bookId: book.id, borrowedAt: DAY, dueAt: new Date("2027-01-30") } })
    const ruleBadge = await db.badgeDefinition.create({
      data: { schoolId, code: "D3_READER", name: "Reader", nameAr: "قارئ", icon: "📚", color: "#0ea5e9", rule: "LIBRARY_LOANS", threshold: 1 },
    })

    const result = await syncSchoolBadges(schoolId)
    expect(result.evaluated).toBeGreaterThanOrEqual(3000)
    expect(result.created).toBeGreaterThanOrEqual(1)
    expect(await db.studentBadge.findFirst({ where: { studentId: one.id, badgeId: ruleBadge.id } })).not.toBeNull()

    // Idempotent: a second sync creates nothing new.
    const again = await syncSchoolBadges(schoolId)
    expect(again.created).toBe(0)
    // Clean the rule rows so later tests are unaffected (none follow).
    await db.studentBadge.deleteMany({ where: { badgeId: ruleBadge.id } })
    await db.badgeDefinition.delete({ where: { id: ruleBadge.id } })
    await db.bookLoan.deleteMany({ where: { bookId: book.id } })
    await db.book.delete({ where: { id: book.id } })
  })
})

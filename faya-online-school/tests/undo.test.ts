/**
 * T5 — taking back an import.
 *
 * Take back right away (everything the import made goes), after attendance
 * was marked for one child (that child, its guardian and the link stay, the
 * rest goes), after a name was corrected (the renamed child stays), while
 * somebody marks attendance at the same moment (409 CHANGED), and twice at
 * once (one wins). A child who was there BEFORE the import is never deleted.
 *
 * Like the screen, every confirm carries the plan its preview showed — a
 * plan that no longer agrees answers 409 CHANGED with the fresh plan.
 */
import { readFileSync } from "node:fs"
import path from "node:path"

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { DAY, call } from "./helpers/school"
import { POST as importPOST } from "@/app/api/v1/import/[kind]/route"
import { POST as undoPOST } from "@/app/api/v1/import/undo/route"
import { dependentsOf } from "@/lib/import/undo"
import type { UndoPreview } from "@/lib/import/undo"

jest.setTimeout(300_000)

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")

/** What the screen sends back with the confirm: the plan its preview showed. */
const expectedOf = (preview: UndoPreview) => ({
  go: preview.go.map((r) => ({ model: r.model, recordId: r.recordId })),
  stay: preview.stay.map((r) => ({ model: r.model, recordId: r.recordId })),
})

let schoolId = ""
let yearId = ""
let gradeId = ""
let classId = ""
let adminId = ""

async function sign(roleKey: string, userId: string) {
  await signInAs(roleKey, userId)
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Undo school", nameAr: "Undo school", code: "U" } })
  schoolId = school.id
  const year = await db.academicYear.create({ data: { schoolId, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: DAY, isActive: true } })
  yearId = year.id
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G3", nameAr: "G3", level: 3 } })
  gradeId = grade.id
  const room = await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: gradeId, name: "Grade 3 - A", nameAr: "الصف 3 - A", section: "A", capacity: 30 } })
  classId = room.id
  adminId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

// Each test brings its own phones: a phone that is in the school already is
// a question for staff, not a silent link.
const phoneOf = (prefix: string, n: number) => `0777${String([...prefix].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 90000, 7) + 10000)}${n}`

const STUDENTS_CSV = (prefix = "Undo", extra = "") =>
  [
    "Student number,Name,Gender,Date of birth,Class,Guardian 1 name,Guardian 1 phone",
    `,${prefix} Child One,MALE,05/04/2014,Grade 3 - A,${prefix} Guardian One,${phoneOf(prefix, 1)}`,
    `,${prefix} Child Two,FEMALE,06/05/2014,Grade 3 - A,${prefix} Guardian Two,${phoneOf(prefix, 2)}`,
    `,${prefix} Child Three,MALE,07/06/2014,Grade 3 - A,${prefix} Guardian Three,${phoneOf(prefix, 3)}`,
    extra,
  ]
    .filter(Boolean)
    .join("\n")

async function importStudents(prefix = "Undo", expectedNew = 3) {
  const res = await call(importPOST, "/x", {
    method: "POST",
    params: { kind: "students" },
    body: { bytesBase64: b64(STUDENTS_CSV(prefix)), mode: "commit", expected: { new: expectedNew, exists: 0, faults: 0 } },
  })
  return res
}

describe("T5 — the take-back", () => {
  it("take back right away: everything the import made goes", async () => {
    await sign("SCHOOL_ADMIN", adminId)
    const made = await importStudents()
    expect(made.status).toBe(201)
    const job = await db.importJob.findUniqueOrThrow({ where: { importNo: made.data.importNo } })
    expect(await db.student.count({ where: { fullName: { contains: "Child" } } })).toBe(3)

    const undo = await call(undoPOST, "/x", { method: "POST", body: { jobId: job.id, mode: "preview" } })
    expect(undo.status).toBe(200)
    expect(undo.data.go.filter((r: { model: string }) => r.model === "Student")).toHaveLength(3) // the three students (their guardians and links go too)
    expect(undo.data.stay).toHaveLength(0)

    const done = await call(undoPOST, "/x", {
      method: "POST",
      body: { jobId: job.id, mode: "confirm", reason: "Wrong file imported", expected: expectedOf(undo.data) },
    })
    expect(done.status).toBe(200)
    expect(done.data.status).toBe("TAKEN_BACK")
    expect(await db.student.count({ where: { fullName: { contains: "Child" } } })).toBe(0)
    expect(await db.guardian.count({ where: { fullName: { contains: "Guardian" } } })).toBe(0)
    const after = await db.importJob.findUniqueOrThrow({ where: { id: job.id } })
    expect(after.status).toBe("TAKEN_BACK")
    expect(after.reason).toBe("Wrong file imported")

    // The file can be imported again afterwards.
    const again = await importStudents("Undo")
    expect(again.status).toBe(201)
  })

  it("after attendance was marked for one child: that child, its guardian and the link stay, the rest goes", async () => {
    await sign("SCHOOL_ADMIN", adminId)
    const made = await importStudents("Attend")
    expect(made.status).toBe(201)
    const job = await db.importJob.findUniqueOrThrow({ where: { importNo: made.data.importNo } })
    const children = await db.student.findMany({ where: { fullName: { contains: "Attend Child" } }, orderBy: { fullName: "asc" } })
    expect(children).toHaveLength(3)
    // Attendance for ONE child (a session in the class + a record).
    const session = await db.attendanceSession.create({ data: { schoolId, classRoomId: classId, date: DAY, status: "OPEN" } })
    await db.attendanceRecord.create({ data: { sessionId: session.id, studentId: children[0].id, status: "PRESENT" } })

    const undo = await call(undoPOST, "/x", { method: "POST", body: { jobId: job.id, mode: "preview" } })
    // The child, the place in the class, the guardian and the link stay; the
    // other eight records go.
    expect(undo.data.stay).toHaveLength(4)
    expect(undo.data.go).toHaveLength(8)
    expect(undo.data.stay.find((r: { model: string }) => r.model === "Student").reason).toMatch(/Used by: attendance/i)

    const done = await call(undoPOST, "/x", {
      method: "POST",
      body: { jobId: job.id, mode: "confirm", reason: "Wrong file, one child used", expected: expectedOf(undo.data) },
    })
    expect(done.status).toBe(200)
    expect(done.data.status).toBe("PARTLY_TAKEN_BACK")
    // The child with attendance stays; the other two go.
    expect(await db.student.count({ where: { id: children[0].id } })).toBe(1)
    expect(await db.student.count({ where: { fullName: { contains: "Attend Child Two" } } })).toBe(0)
    expect(await db.student.count({ where: { fullName: { contains: "Attend Child Three" } } })).toBe(0)
    // The staying child keeps its guardian.
    expect(await db.guardian.count({ where: { fullName: { contains: "Attend Guardian" } } })).toBe(1)
  })

  it("after a name was corrected: the renamed child stays (the hash changed)", async () => {
    await sign("SCHOOL_ADMIN", adminId)
    const made = await importStudents("Rename")
    expect(made.status).toBe(201)
    const job = await db.importJob.findUniqueOrThrow({ where: { importNo: made.data.importNo } })
    const child = await db.student.findFirstOrThrow({ where: { fullName: "Rename Child One" } })
    // A rename through the screen goes through nameColumnsOf — searchName
    // changes with it.
    await db.student.update({ where: { id: child.id }, data: { fullName: "Corrected Child One", searchName: "corrected child correctedchildone" } })

    // The preview already knows: the renamed child stays.
    const undo = await call(undoPOST, "/x", { method: "POST", body: { jobId: job.id, mode: "preview" } })
    const renamedStay = undo.data.stay.find((r: { model: string; reason: string }) => r.model === "Student")
    expect(renamedStay?.reason).toMatch(/Changed since the import/i)

    const done = await call(undoPOST, "/x", {
      method: "POST",
      body: { jobId: job.id, mode: "confirm", reason: "Not needed anymore", expected: expectedOf(undo.data) },
    })
    expect(done.status).toBe(200)
    expect(done.data.status).toBe("PARTLY_TAKEN_BACK")
    // The renamed child stays (the hash changed); the others go.
    expect(await db.student.count({ where: { id: child.id } })).toBe(1)
    expect(await db.student.count({ where: { fullName: { contains: "Rename Child Two" } } })).toBe(0)
  })

  it("a child who was there BEFORE the import is never deleted", async () => {
    await sign("SCHOOL_ADMIN", adminId)
    const child = await signInAs("STUDENT")
    const preExisting = await db.student.create({ data: { schoolId, userId: child, studentNo: "FAYA-STU-9601", fullName: "Pre-existing Child", searchName: "pre-existing child", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: classId } })
    await db.enrollment.create({ data: { studentId: preExisting.id, classRoomId: classId, academicYearId: yearId, status: "ACTIVE" } })
    await signInAs("SCHOOL_ADMIN", adminId)

    const made = await importStudents("Pre")
    expect(made.status).toBe(201)
    const job = await db.importJob.findUniqueOrThrow({ where: { importNo: made.data.importNo } })
    const undo = await call(undoPOST, "/x", { method: "POST", body: { jobId: job.id, mode: "preview" } })
    // The pre-existing child is NOT in the job's items, so it is never a
    // candidate for deletion.
    expect(JSON.stringify(undo.data)).not.toContain("Pre-existing")
    const done = await call(undoPOST, "/x", {
      method: "POST",
      body: { jobId: job.id, mode: "confirm", reason: "Undo test", expected: expectedOf(undo.data) },
    })
    expect(done.status).toBe(200)
    expect(await db.student.findUniqueOrThrow({ where: { id: preExisting.id } })).toEqual(expect.objectContaining({ fullName: "Pre-existing Child" }))
  })

  it("while somebody marks attendance between the preview and the press: 409 CHANGED", async () => {
    await sign("SCHOOL_ADMIN", adminId)
    const made = await importStudents("Concurrent")
    expect(made.status).toBe(201)
    const job = await db.importJob.findUniqueOrThrow({ where: { importNo: made.data.importNo } })
    const children = await db.student.findMany({ where: { fullName: { contains: "Concurrent Child" } } })

    // The preview passes; then attendance lands before the press — the
    // take-back answers 409 CHANGED and nothing is deleted.
    const session = await db.attendanceSession.create({ data: { schoolId, classRoomId: classId, date: DAY, status: "OPEN" } })
    const preview = await call(undoPOST, "/x", { method: "POST", body: { jobId: job.id, mode: "preview" } })
    expect(preview.status).toBe(200)
    await db.attendanceRecord.create({ data: { sessionId: session.id, studentId: children[0].id, status: "ABSENT" } })
    const done = await call(undoPOST, "/x", {
      method: "POST",
      body: { jobId: job.id, mode: "confirm", reason: "Concurrent test", expected: expectedOf(preview.data) },
    })
    expect(done.status).toBe(409)
    expect(done.error?.code).toBe("CHANGED")
    // The refusal carries the fresh plan: the attended child now stays.
    expect(done.error?.details?.stay?.some((r: { model: string }) => r.model === "Student")).toBe(true)
    expect(await db.student.count({ where: { fullName: { contains: "Concurrent Child" } } })).toBe(3)
  })

  it("twice at once: one take-back wins, the other answers 409", async () => {
    await sign("SCHOOL_ADMIN", adminId)
    const made = await importStudents("Twice")
    expect(made.status).toBe(201)
    const job = await db.importJob.findUniqueOrThrow({ where: { importNo: made.data.importNo } })
    const preview = await call(undoPOST, "/x", { method: "POST", body: { jobId: job.id, mode: "preview" } })
    const [a, b] = await Promise.all([
      call(undoPOST, "/x", { method: "POST", body: { jobId: job.id, mode: "confirm", reason: "First taker", expected: expectedOf(preview.data) } }),
      call(undoPOST, "/x", { method: "POST", body: { jobId: job.id, mode: "confirm", reason: "Second taker", expected: expectedOf(preview.data) } }),
    ])
    const winners = [a, b].filter((r) => r.status === 200)
    expect(winners).toHaveLength(1)
    for (const r of [a, b].filter((x) => x.status !== 200)) {
      expect(r.status).toBe(409)
    }
    expect(await db.student.count({ where: { fullName: { contains: "Twice Child" } } })).toBe(0)
  })

  it("the undo covers every relation to Student, Guardian, Employee, ClassRoom, FeeType and FeeStructure", () => {
    // Read from the schema here, apart from undo.ts: a new table, or a new
    // column that only holds an id, fails until the undo knows it.
    const targets = ["Student", "Guardian", "Employee", "ClassRoom", "FeeType", "FeeStructure"]
    const schema = readFileSync(path.resolve(__dirname, "../prisma/schema.prisma"), "utf8")
    const missing: string[] = []
    let seen = 0
    for (const [, model, body] of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
      const related = new Set<string>()
      for (const line of body.split("\n").map((l) => l.replace(/\/\/.*/, ""))) {
        const relation = /^\s+\w+\s+(\w+)\??\s.*fields:\s*\[(\w+)\]/.exec(line)
        if (!relation) continue
        related.add(relation[2])
        if (!targets.includes(relation[1])) continue
        seen++
        if (!dependentsOf(relation[1]).some((d) => d.model === model && d.field === relation[2])) missing.push(`${model}.${relation[2]}`)
      }
      // A plain column named after one of them. guardianUserId is a login.
      for (const line of body.split("\n")) {
        const column = /^\s+(\w*?(student|guardian|employee|teacher|classRoom|feeType|feeStructure)Id)\s+String/i.exec(line)
        if (!column || related.has(column[1])) continue
        seen++
        if (!targets.some((t) => dependentsOf(t).some((d) => d.model === model && d.field === column[1]))) missing.push(`${model}.${column[1]}`)
      }
    }
    expect(missing).toEqual([])
    expect(seen).toBeGreaterThan(40)
  })
})

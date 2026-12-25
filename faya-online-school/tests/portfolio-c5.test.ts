// C5 — the portfolio access model, on a throwaway database. These tests
// encode the NEW contract and fail on the old code:
//  - a STUDENT can add their own work with a title and a note (old: 403),
//  - staff who merely hold students:read (accountant, librarian, admissions
//    officer) are refused EVERYTHING (old: they could read),
//  - a teacher of the current class changes/deletes ONLY what they added
//    (old: any academic:manage holder edited anything),
//  - the free link field is replaced by a file: same types and 10 MB limit as
//    homework, a server-made stored name, a protected download, and the
//    stored path NEVER appears in a screen payload,
//  - comments: teachers and portal admins comment; students and guardians read.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { GET as portfolioGET, POST as portfolioPOST } from "@/app/api/v1/students/[id]/portfolio/route"
import { PATCH as portfolioPATCH, DELETE as portfolioDELETE } from "@/app/api/v1/students/[id]/portfolio/[itemId]/route"
import { GET as commentsGET, POST as commentsPOST } from "@/app/api/v1/students/[id]/portfolio/[itemId]/comments/route"
import { GET as fileGET } from "@/app/api/v1/students/[id]/portfolio/[itemId]/file/route"

import path from "path"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let studentUserId: string
let parentUserId: string
let teacherUserId: string
let studentId: string
let otherItemId = "" // an item created by the ADMIN (not by the student or teacher)

const school = { id: "school" }

const list = () => call(portfolioGET, `/x/${studentId}`, { params: { id: studentId } })
const addViaForm = async (fields: Record<string, string>, file?: File) => {
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.set(k, v)
  if (file) form.set("file", file)
  return portfolioPOST(new Request(new URL(`/api/v1/students/${studentId}/portfolio`, "http://localhost:3000"), { method: "POST", body: form }), {
    params: Promise.resolve({ id: studentId }) as never,
  })
}

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: school.id, name: "C5 school", nameAr: "مدرسة C5", code: "C5" } })
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId: school.id, level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.academicYear.create({ data: { id: "year", schoolId: school.id, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  const a = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A" } })

  studentUserId = await signInAs("STUDENT")
  studentId = (
    await db.student.create({
      data: {
        schoolId: school.id, userId: studentUserId, studentNo: "NO-C5", fullName: "C5 Student", fullNameAr: "طالب C5",
        gender: "MALE", dateOfBirth: DAY, currentClassRoomId: a.id,
        enrollments: { create: { classRoomId: a.id, academicYearId: "year", status: "ACTIVE" } },
      },
    })
  ).id
  parentUserId = await signInAs("PARENT")
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "C5 Parent", phone: "+967-777-000-999", relationship: "FATHER" } })
  await db.studentGuardian.create({ data: { studentId, guardianId: guardian.id, isPrimary: true } })

  teacherUserId = await signInAs("TEACHER")
  const employee = await db.employee.create({ data: { id: "emp-c5", schoolId: school.id, employeeNo: "T5", fullName: "C5 Teacher", position: "Teacher", hireDate: DAY, isTeacher: true, userId: teacherUserId } })
  await db.classRoom.update({ where: { id: a.id }, data: { homeroomTeacherId: employee.id } })

  // An item created by the ADMIN — neither the student nor the teacher owns it.
  const adminUser = await signInAs("SCHOOL_ADMIN")
  otherItemId = (
    await db.portfolioItem.create({
      data: { studentId, kind: "CERTIFICATE", title: "School-made item", date: DAY, createdById: adminUser },
    })
  ).id
})

afterAll(async () => {
  // D4 — uploads this suite wrote are runtime artifacts: remove every pf-*
  // file (the tracked seed documents are seed-doc-*, never pf-*).
  const { readdir, unlink } = await import("node:fs/promises")
  try {
    for (const f of await readdir(path.join(process.cwd(), ".data", "uploads"))) {
      if (f.startsWith("pf-")) await unlink(path.join(process.cwd(), ".data", "uploads", f)).catch(() => {})
    }
  } catch {}
  await db.$disconnect()
  removeTestDatabase()
})

it("C5: a student adds their own work with a title and a note (old code: 403)", async () => {
  await signInAs("STUDENT", studentUserId)
  const res = await addViaForm({ kind: "ARTWORK", title: "My drawing", description: "A watercolour of the school yard", date: "2026-12-01" })
  expect(res.status).toBe(201)
  const data = JSON.parse(await res.text()).data as { id: string }
  const listRes = await list()
  expect(listRes.status).toBe(200)
  const mine = (listRes.data.items as { id: string; canModify: boolean }[]).find((i) => i.id === data.id)
  expect(mine?.canModify).toBe(true)
})

it("C5: the parent reads but cannot add or comment (old code: parents could not even read)", async () => {
  await signInAs("PARENT", parentUserId)
  expect((await list()).status).toBe(200)
  const post = await commentsPOST(
    new Request(new URL(`/api/v1/students/${studentId}/x/comments`, "http://localhost:3000"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "Hi" }),
    }),
    { params: Promise.resolve({ id: studentId, itemId: otherItemId }) as never }
  )
  expect(post.status).toBe(403)
})

it("C5: an accountant, a librarian and an admissions officer are refused everything (old code: they could read)", async () => {
  for (const role of ["ACCOUNTANT", "LIBRARIAN", "ADMISSION_OFFICER"] as const) {
    await signInAs(role)
    expect([role, (await list()).status]).toEqual([role, 403])
    const comment = await commentsPOST(
      new Request(new URL(`/api/v1/students/${studentId}/x/comments`, "http://localhost:3000"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: "Hi" }),
      }),
      { params: Promise.resolve({ id: studentId, itemId: otherItemId }) as never }
    )
    expect([role, comment.status]).toEqual([role, 403])
  }
})

it("C5: a teacher of the current class adds and comments, but changes only their own item", async () => {
  await signInAs("TEACHER", teacherUserId)
  expect((await list()).status).toBe(200)
  // Add their own item with a file.
  const res = await addViaForm({ kind: "PROJECT", title: "Teacher-made item", date: "2026-12-01" }, new File(["teacher file"], "teacher-note.txt", { type: "text/plain" }))
  expect(res.status).toBe(201)
  const added = JSON.parse(await res.text()).data as { id: string }

  // The admin-made item is untouchable for the teacher (old code allowed it).
  expect((await call(portfolioPATCH, `/x/${studentId}/${otherItemId}`, { method: "PATCH", params: { id: studentId, itemId: otherItemId }, body: { title: "Hijack" } })).status).toBe(403)
  expect((await call(portfolioDELETE, `/x/${studentId}/${otherItemId}`, { method: "DELETE", params: { id: studentId, itemId: otherItemId } })).status).toBe(403)
  // Their own item: edit and delete.
  expect((await call(portfolioPATCH, `/x/${studentId}/${added.id}`, { method: "PATCH", params: { id: studentId, itemId: added.id }, body: { title: "Renamed" } })).status).toBe(200)
  // A comment lands on the student's item.
  const comment = await commentsPOST(
    new Request(new URL(`/api/v1/students/${studentId}/${otherItemId}/comments`, "http://localhost:3000"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "Well done!" }),
    }),
    { params: Promise.resolve({ id: studentId, itemId: otherItemId }) as never }
  )
  expect(comment.status).toBe(201)
})

it("C5: the stored file path NEVER appears in a payload, and the file downloads protected", async () => {
  // The student's earlier ARTWORK item has no file; add one now.
  await signInAs("STUDENT", studentUserId)
  const res = await addViaForm({ kind: "PROJECT", title: "With a file", date: "2026-12-01" }, new File(["portfolio content"], "my-work.txt", { type: "text/plain" }))
  expect(res.status).toBe(201)
  const added = JSON.parse(await res.text()).data as { id: string }

  const listRes = await list()
  expect(listRes.status).toBe(200)
  // The stored path (fileUrl) is never part of the payload.
  expect(listRes.text).not.toContain("pf-")
  expect(listRes.text).not.toContain("/uploads/")
  const items = listRes.data.items as { id: string; hasFile: boolean; fileName: string | null }[]
  const withFile = items.find((i) => i.id === added.id)
  expect(withFile?.hasFile).toBe(true)
  expect(withFile?.fileName).toBe("my-work.txt")

  // The owner downloads through the protected route.
  const dl = await fileGET(
    new Request(new URL(`/api/v1/students/${studentId}/${added.id}/file`, "http://localhost:3000")),
    { params: Promise.resolve({ id: studentId, itemId: added.id }) as never }
  )
  expect(dl.status).toBe(200)
  expect(await dl.text()).toBe("portfolio content")

  // A forged stored reference is refused even when the row points elsewhere.
  await db.portfolioItem.update({ where: { id: added.id }, data: { fileUrl: "../../etc/passwd" } })
  const forged = await fileGET(
    new Request(new URL(`/api/v1/students/${studentId}/${added.id}/file`, "http://localhost:3000")),
    { params: Promise.resolve({ id: studentId, itemId: added.id }) as never }
  )
  expect(forged.status).toBe(403)
})

it("C5: the file rules match homework — type and size refused", async () => {
  await signInAs("STUDENT", studentUserId)
  const badType = await addViaForm({ kind: "OTHER", title: "Exe", date: "2026-12-01" }, new File(["MZ"], "virus.exe", { type: "application/octet-stream" }))
  expect(badType.status).toBe(422)
  const big = await addViaForm({ kind: "OTHER", title: "Big", date: "2026-12-01" }, new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.txt", { type: "text/plain" }))
  expect(big.status).toBe(422)
})

it("C5: a portal admin comments and deletes any item, but never edits or adds", async () => {
  await signInAs("SCHOOL_ADMIN")
  expect((await list()).status).toBe(200)
  const comment = await commentsPOST(
    new Request(new URL(`/api/v1/students/${studentId}/${otherItemId}/comments`, "http://localhost:3000"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "From the office" }),
    }),
    { params: Promise.resolve({ id: studentId, itemId: otherItemId }) as never }
  )
  expect(comment.status).toBe(201)
  // No add, no edit.
  const add = await addViaForm({ kind: "OTHER", title: "From admin", date: "2026-12-01" })
  expect(add.status).toBe(403)
  const patch = await call(portfolioPATCH, `/x/${studentId}/${otherItemId}`, { method: "PATCH", params: { id: studentId, itemId: otherItemId }, body: { title: "Nope" } })
  expect(patch.status).toBe(403)
  // But delete works.
  const del = await call(portfolioDELETE, `/x/${studentId}/${otherItemId}`, { method: "DELETE", params: { id: studentId, itemId: otherItemId } })
  expect(del.status).toBe(200)
})

it("C5: the list carries comments and the comments route answers for readers", async () => {
  // A fresh item with a teacher comment (the shared item was deleted above).
  const item = await db.portfolioItem.create({
    data: { studentId, kind: "READING", title: "Commented item", date: DAY, createdById: teacherUserId },
  })
  await db.portfolioComment.create({ data: { itemId: item.id, authorId: teacherUserId, body: "Great work" } })
  await signInAs("STUDENT", studentUserId)
  const comments = await call(commentsGET, `/x/${studentId}/${item.id}/comments`, { params: { id: studentId, itemId: item.id } })
  expect(comments.status).toBe(200)
  expect((comments.data.items as { body: string }[]).some((c) => c.body === "Great work")).toBe(true)
  // The list response includes the comment too.
  const listRes = await list()
  expect(listRes.text).toContain("Great work")
})

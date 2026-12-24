import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { PATCH as cardPATCH, GET as cardGET } from "@/app/api/v1/report-cards/[id]/route"
import { POST as versionPOST } from "@/app/api/v1/report-cards/[id]/versions/route"
import { GET as previewGET } from "@/app/api/v1/report-cards/[id]/versions/preview/route"
import { GET as verifyGET } from "@/app/api/v1/verify/[code]/route"
import { docCode } from "@/lib/verify"

// Review finding R2: a published report card is a snapshot. Publishing saves
// the full card (subject lines with averages and letters, total, average,
// rank, comment) as version 1; later grade changes never change what families
// see; a correction issues a recalculated version with a reason; a published
// card without a version is first snapshotted as v1, then corrected as v2;
// the card and its version are always written in one transaction.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let staffId: string
let termId: string
let classRoomId: string
let classSubjectId: string
let parentUserId: string
let studentAId: string
let cardAId: string

async function makeStudent(tag: string, withParent = false) {
  const userId = withParent ? await signInAs("PARENT") : null
  const student = await db.student.create({
    data: { schoolId: "school", userId, studentNo: `NO-${tag}`, fullName: `Student ${tag}`, fullNameAr: `Student ${tag}`, gender: "MALE", dateOfBirth: DAY, currentClassRoomId: classRoomId },
  })
  return { student, userId }
}

async function addRecord(studentId: string, score: number) {
  return db.gradeRecord.create({
    data: { termId, studentId, classSubjectId, type: "HOMEWORK", score, maxScore: 100 },
  })
}

async function makeCard(studentId: string, opts: { average: number; rank: number; total: number; published?: boolean; comment?: string }) {
  return db.reportCard.create({
    data: {
      termId,
      studentId,
      totalScore: opts.total,
      average: opts.average,
      rank: opts.rank,
      comment: opts.comment ?? null,
      publishedAt: opts.published ? DAY : null,
    },
  })
}

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "R2 school", nameAr: "R2 school", code: "R2" } })
  const year = await db.academicYear.create({ data: { schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  const term = await db.term.create({ data: { academicYearId: year.id, name: "T1", nameAr: "T1", startDate: DAY, endDate: DAY, isActive: true } })
  termId = term.id
  const grade = await db.gradeLevel.create({ data: { schoolId: "school", name: "G1", nameAr: "G1", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId: "school", academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  classRoomId = room.id
  const subject = await db.subject.create({ data: { schoolId: "school", code: "MATH", name: "Maths", nameAr: "Maths" } })
  const cs = await db.classSubject.create({ data: { classRoomId: room.id, subjectId: subject.id } })
  classSubjectId = cs.id
  staffId = await signInAs("SCHOOL_ADMIN")

  const a = await makeStudent("A", true)
  studentAId = a.student.id
  parentUserId = a.userId as string
  // Link the parent properly: a parent reads only through their guardian profile.
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "Parent A", phone: "+967700000001" } })
  await db.studentGuardian.create({ data: { studentId: studentAId, guardianId: guardian.id, isPrimary: true } })
  const b = await makeStudent("B")
  const c = await makeStudent("C")
  await db.enrollment.create({ data: { studentId: a.student.id, classRoomId, academicYearId: year.id, status: "ACTIVE" } })
  await db.enrollment.create({ data: { studentId: b.student.id, classRoomId, academicYearId: year.id, status: "ACTIVE" } })
  await db.enrollment.create({ data: { studentId: c.student.id, classRoomId, academicYearId: year.id, status: "ACTIVE" } })
  await addRecord(a.student.id, 80)
  await addRecord(b.student.id, 60)
  await addRecord(c.student.id, 70)
  cardAId = (await makeCard(a.student.id, { average: 80, rank: 1, total: 80 })).id
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

beforeEach(async () => {
  await signInAs("SCHOOL_ADMIN", staffId)
})

it("publishing saves version 1 with the full card, and later grade changes never change it", async () => {
  const res = await call(cardPATCH, "/x", { method: "PATCH", body: { publish: true, comment: "Great term" }, params: { id: cardAId } })
  expect(res.status).toBe(200)

  const v1 = await db.reportCardVersion.findFirst({ where: { cardId: cardAId }, orderBy: { version: "asc" } })
  expect(v1?.version).toBe(1)
  expect(v1?.average).toBe(80)
  expect(v1?.comment).toBe("Great term")
  const lines = JSON.parse(v1?.lines ?? "[]") as { average: number; letter: string; subject: { name: string } }[]
  expect(lines).toHaveLength(1)
  expect(lines[0].average).toBe(80)
  expect(lines[0].letter).toBeTruthy()

  // Grades move afterwards; the card shown to families stays frozen.
  const record = await db.gradeRecord.findFirst({ where: { studentId: studentAId, termId } })
  await db.gradeRecord.update({ where: { id: record!.id }, data: { score: 95 } })
  await db.reportCard.update({ where: { id: cardAId }, data: { average: 999 } }) // even a stray write to the row

  await signInAs("PARENT", parentUserId)
  const read = await call(cardGET, "/x", { params: { id: cardAId } })
  expect(read.status).toBe(200)
  expect(read.data.average).toBe(80)
  expect(read.data.comment).toBe("Great term")
  expect(read.data.lines[0].average).toBe(80)
  expect(read.data.version.number).toBe(1)
  expect(read.data.version.date).toBeTruthy()
  await signInAs("SCHOOL_ADMIN", staffId)
})

it("a new version recalculates from the gradebook with a reason and keeps the comment", async () => {
  // Current gradebook says 95 (changed by the previous test).
  const preview = await call(previewGET, "/x", { params: { id: cardAId } })
  expect(preview.status).toBe(200)
  expect(preview.data.old.version).toBe(1)
  expect(preview.data.old.average).toBe(80)
  expect(preview.data.new.average).toBe(95)
  expect(preview.data.new.version).toBe(2)
  expect(preview.data.new.comment).toBe("Great term") // kept unless changed

  const res = await call(versionPOST, "/x", { method: "POST", body: { reason: "Wrong score entered" }, params: { id: cardAId } })
  expect(res.status).toBe(200)
  expect(res.data.version).toBe(2)

  const v2 = await db.reportCardVersion.findFirst({ where: { cardId: cardAId }, orderBy: { version: "desc" } })
  expect(v2?.average).toBe(95)
  expect(v2?.comment).toBe("Great term")
  const lines = JSON.parse(v2?.lines ?? "[]") as { average: number }[]
  expect(lines[0].average).toBe(95)
  // The card row matches its newest version.
  const card = await db.reportCard.findUnique({ where: { id: cardAId } })
  expect(card?.average).toBe(95)
  expect(card?.totalScore).toBe(v2?.totalScore)

  // Families now see the corrected snapshot, not the gradebook.
  await signInAs("PARENT", parentUserId)
  const read = await call(cardGET, "/x", { params: { id: cardAId } })
  expect(read.data.average).toBe(95)
  expect(read.data.version.number).toBe(2)
  await signInAs("SCHOOL_ADMIN", staffId)
})

it("a published card without a version gets v1 (its present state), then the correction as v2", async () => {
  const other = await db.student.findFirst({ where: { fullName: "Student B" } })
  const legacy = await makeCard(other!.id, { average: 60, rank: 2, total: 60, published: true, comment: "Legacy card" })

  // Families can already read it, and the first read freezes it.
  const read = await call(cardGET, "/x", { params: { id: legacy.id } })
  expect(read.status).toBe(200)
  const v1 = await db.reportCardVersion.findFirst({ where: { cardId: legacy.id }, orderBy: { version: "asc" } })
  expect(v1?.version).toBe(1)
  expect(v1?.average).toBe(60)
  expect(v1?.comment).toBe("Legacy card")
  expect(JSON.parse(v1?.lines ?? "[]")).toHaveLength(1)

  // The correction becomes version 2, recalculated (records 60 + 100 -> 80).
  await addRecord(other!.id, 100)
  const res = await call(versionPOST, "/x", { method: "POST", body: { reason: "Correction after review", comment: "Improved" }, params: { id: legacy.id } })
  expect(res.status).toBe(200)
  expect(res.data.version).toBe(2)
  const v2 = await db.reportCardVersion.findFirst({ where: { cardId: legacy.id }, orderBy: { version: "desc" } })
  expect(v2?.average).toBe(80)
  expect(v2?.comment).toBe("Improved")
  expect(v1?.average).toBe(60) // old snapshot intact
})

it("two corrections at once give two versions in a row, never a changed card without a version", async () => {
  const third = await db.student.findFirst({ where: { fullName: "Student C" } })
  const card = (await makeCard(third!.id, { average: 70, rank: 2, total: 70, published: true })).id
  const results = await Promise.all([
    call(versionPOST, "/x", { method: "POST", body: { reason: "First correction" }, params: { id: card } }),
    call(versionPOST, "/x", { method: "POST", body: { reason: "Second correction" }, params: { id: card } }),
  ])
  const ok = results.filter((r) => r.status === 200)
  expect(ok.length).toBeGreaterThanOrEqual(1)
  for (const r of results) {
    if (r.status !== 200) expect(r.status).toBe(409) // a clear conflict, not a broken state
  }
  // Every card change has a version behind it: one v1 snapshot for the
  // published card, plus one correction version per successful request.
  const versions = await db.reportCardVersion.findMany({ where: { cardId: card }, orderBy: { version: "asc" } })
  expect(versions.length).toBe(ok.length + 1)
  const cardRow = await db.reportCard.findUnique({ where: { id: card } })
  const newest = versions[versions.length - 1]
  expect(cardRow?.average).toBe(newest.average)
  const numbers = versions.map((v) => v.version)
  expect(new Set(numbers).size).toBe(numbers.length)
})

it("the document check answers with the newest version", async () => {
  const code = docCode("REPORT", cardAId)
  const res = await call(verifyGET, "/x", { params: { code } })
  expect(res.status).toBe(200)
  expect(res.data.doc.gpa).toBeTruthy()
  expect(res.data.doc.version).toBe(2)
})

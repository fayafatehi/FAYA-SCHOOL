import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { PATCH as cardPATCH, GET as cardGET } from "@/app/api/v1/report-cards/[id]/route"
import { GET as cardsGET } from "@/app/api/v1/report-cards/route"
import { POST as versionPOST } from "@/app/api/v1/report-cards/[id]/versions/route"
import { GET as previewGET } from "@/app/api/v1/report-cards/[id]/versions/preview/route"
import { GET as verifyGET } from "@/app/api/v1/verify/[code]/route"
import { POST as generatePOST } from "@/app/api/v1/report-cards/generate/route"
import { docCode } from "@/lib/verify"
import { rankStudents } from "@/lib/report-cards"
import { freezePublishedCards } from "../prisma/changes/2026-12-24-freeze-published-cards"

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

describe("one ranking for Generate and for corrections", () => {
  const rec = (studentId: string, classSubjectId: string, score: number, type = "QUIZ") => ({ studentId, classSubjectId, type, score, maxScore: 100 })

  it("ranks by the mean of the subject averages, each subject with its own weights", () => {
    const records = [rec("a", "maths", 100), rec("a", "maths", 100), rec("a", "maths", 100), rec("a", "arabic", 40), rec("b", "maths", 80), rec("b", "arabic", 80)]
    expect(rankStudents(records, new Map())).toEqual([
      { studentId: "b", totalScore: 160, average: 80, rank: 1 },
      { studentId: "a", totalScore: 340, average: 70, rank: 2 },
    ])

    // Only Arabic is weighted: the exam counts three times the quiz there.
    const weighted = [rec("a", "arabic", 100, "EXAM"), rec("a", "arabic", 0, "QUIZ"), rec("a", "maths", 50, "EXAM"), rec("a", "maths", 50, "QUIZ"), rec("b", "arabic", 60, "EXAM"), rec("b", "maths", 60, "QUIZ")]
    expect(rankStudents(weighted, new Map([["arabic", { EXAM: 75, QUIZ: 25 }]])).map((r) => [r.studentId, r.average, r.rank])).toEqual([["a", 62.5, 1], ["b", 60, 2]])
  })

  it("lets students with the same average share the better rank", () => {
    const records = [rec("a", "m", 90), rec("b", "m", 90), rec("c", "m", 70)]
    expect(rankStudents(records, new Map()).map((r) => [r.studentId, r.rank])).toEqual([["a", 1], ["b", 1], ["c", 3]])
  })

  it("keeps average and rank in a correction when no grade changed", async () => {
    const year = await db.academicYear.findFirstOrThrow()
    const grade = await db.gradeLevel.findFirstOrThrow()
    const room = await db.classRoom.create({ data: { schoolId: "school", academicYearId: year.id, gradeLevelId: grade.id, name: "1R", nameAr: "1R" } })
    const subjects: string[] = []
    for (const code of ["RM", "RA"]) {
      const subject = await db.subject.create({ data: { schoolId: "school", code, name: code, nameAr: code } })
      subjects.push((await db.classSubject.create({ data: { classRoomId: room.id, subjectId: subject.id } })).id)
    }
    const student = async (no: string, scores: [number, number][]) => {
      const s = await db.student.create({ data: { schoolId: "school", studentNo: no, fullName: no, gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id } })
      await db.enrollment.create({ data: { studentId: s.id, classRoomId: room.id, academicYearId: year.id, status: "ACTIVE" } })
      for (const [subject, score] of scores) await db.gradeRecord.create({ data: { termId, studentId: s.id, classSubjectId: subjects[subject], type: "QUIZ", score, maxScore: 100 } })
      return s.id
    }
    const a = await student("RANK-A", [[0, 100], [0, 100], [0, 100], [1, 40]])
    const b = await student("RANK-B", [[0, 80], [1, 80]])
    expect((await call(generatePOST, "/x", { method: "POST", body: { termId, classRoomId: room.id } })).data.generated).toBe(2)
    const cards = await db.reportCard.findMany({ where: { studentId: { in: [a, b] } }, orderBy: { rank: "asc" } })
    expect(cards.map((c) => [c.studentId, c.average, c.rank])).toEqual([[b, 80, 1], [a, 70, 2]])

    const card = cards[1].id
    await call(cardPATCH, "/x", { method: "PATCH", body: { publish: true }, params: { id: card } })
    const preview = await call(previewGET, "/x", { params: { id: card } })
    expect([preview.data.new.average, preview.data.new.rank]).toEqual([70, 2])
    expect((await call(versionPOST, "/x", { method: "POST", body: { reason: "Comment only", comment: "Fixed a typo" }, params: { id: card } })).status).toBe(200)
    const after = await db.reportCard.findUniqueOrThrow({ where: { id: card } })
    expect([after.totalScore, after.average, after.rank]).toEqual([340, 70, 2])
    // The other student's card is not touched.
    expect(await db.reportCard.findUniqueOrThrow({ where: { id: cards[0].id } })).toEqual(cards[0])
  })
})

describe("a published card and people pressing at the same moment", () => {
  it("publishes once, and a comment can't slip onto a published card", async () => {
    const card = await makeCard((await makeStudent("P1")).student.id, { average: 50, rank: 1, total: 50 })
    const publish = () => call(cardPATCH, "/x", { method: "PATCH", body: { publish: true }, params: { id: card.id } })
    const comment = () => call(cardPATCH, "/x", { method: "PATCH", body: { comment: "Late comment" }, params: { id: card.id } })
    const [, , late] = await Promise.all([publish(), publish(), comment()])
    const versions = await db.reportCardVersion.findMany({ where: { cardId: card.id } })
    expect(versions).toHaveLength(1)
    // Either the comment came first and is part of version 1, or it was refused.
    const saved = await db.reportCard.findUniqueOrThrow({ where: { id: card.id } })
    expect(saved.comment).toBe(versions[0].comment)
    expect([200, 409]).toContain(late.status)
    expect((await publish()).status).toBe(200)
    expect((await comment()).status).toBe(409)
  })

  it("refuses a correction compared with an older version", async () => {
    const card = await makeCard((await makeStudent("P2")).student.id, { average: 50, rank: 1, total: 50 })
    await call(cardPATCH, "/x", { method: "PATCH", body: { publish: true }, params: { id: card.id } })
    const correct = (reason: string) => call(versionPOST, "/x", { method: "POST", body: { reason, baseVersion: 1 }, params: { id: card.id } })
    expect((await correct("First person")).status).toBe(200)
    const second = await correct("Second person")
    expect([second.status, second.error.code]).toEqual([409, "CARD_CHANGED"])
    expect(await db.reportCardVersion.count({ where: { cardId: card.id } })).toBe(2)
  })

  it("shows families the version and its date, but not the reason written for staff", async () => {
    const guardian = await db.guardian.findFirstOrThrow({ where: { userId: parentUserId } })
    const child = (await makeStudent("P3")).student
    await db.studentGuardian.create({ data: { studentId: child.id, guardianId: guardian.id } })
    const card = await makeCard(child.id, { average: 50, rank: 1, total: 50, published: true })
    await call(versionPOST, "/x", { method: "POST", body: { reason: "ZZSTAFFONLY" }, params: { id: card.id } })
    await signInAs("PARENT", parentUserId)
    for (const res of [await call(cardGET, "/x", { params: { id: card.id } }), await call(cardsGET, `/x?studentId=${child.id}`)]) {
      expect(res.status).toBe(200)
      expect(res.text).toContain('"version":{"number":2')
      expect(res.text).not.toContain("ZZSTAFFONLY")
    }
  })
})

describe("cards published before versions were stored", () => {
  it("are frozen once by the change script, which is safe to run twice", async () => {
    await freezePublishedCards()
    const none = await makeStudent("F1")
    const noLines = await makeStudent("F2")
    await addRecord(none.student.id, 50)
    await addRecord(noLines.student.id, 50)
    const cardA = await makeCard(none.student.id, { average: 50, rank: 3, total: 50, published: true, comment: "Old" })
    const cardB = await makeCard(noLines.student.id, { average: 50, rank: 3, total: 50, published: true })
    await db.reportCardVersion.create({ data: { cardId: cardB.id, version: 1, reason: "First publication", average: 50, totalScore: 50, rank: 3 } })
    const draft = await makeCard((await makeStudent("F3")).student.id, { average: 1, rank: 1, total: 1 })

    expect((await freezePublishedCards()).frozen).toBe(2)
    expect((await freezePublishedCards()).frozen).toBe(0)
    expect(await db.reportCardVersion.count({ where: { cardId: draft.id } })).toBe(0)

    // Later grades no longer show on either card.
    await addRecord(none.student.id, 100)
    await addRecord(noLines.student.id, 100)
    for (const id of [cardA.id, cardB.id]) {
      const read = await call(cardGET, "/x", { params: { id } })
      expect([read.data.average, read.data.lines[0].average]).toEqual([50, 50])
    }
    const v1 = await db.reportCardVersion.findFirstOrThrow({ where: { cardId: cardA.id } })
    expect([v1.version, v1.comment, v1.createdAt]).toEqual([1, "Old", DAY])
  })
})

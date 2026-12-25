// C4 — badge review corrections, on a throwaway database. These tests encode
// the NEW contract and fail on the old code:
//  1. A teacher of the student's CURRENT class can give and take back badges
//     (the old code answered 403 — rbac.ts is back to main's version, so the
//     rule lives in the routes now).
//  2. A badge given by hand REQUIRES a reason (old code accepted none).
//  3. A taken-back badge KEEPS its row (who + when) and a sync never gives it
//     again automatically (old code deleted the row, so the next sync
//     re-awarded it).
//  4. Badge definitions accept null descriptions (the screen sends null; the
//     old code answered 422) and families cannot list them (old: 200).
//  5. One day of attendance is not enough for a 95% badge — 20 counted days;
//     3 marks for a grade average (old code qualified on 1).

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as definitionsPOST } from "@/app/api/v1/badges/definitions/route"
import { GET as definitionsGET } from "@/app/api/v1/badges/definitions/route"
import { GET as studentBadgesGET, POST as studentBadgesPOST } from "@/app/api/v1/students/[id]/badges/route"
import { DELETE as studentBadgeDELETE } from "@/app/api/v1/students/[id]/badges/[badgeId]/route"
import { syncSchoolBadges } from "@/lib/badges"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let teacherClassAUserId: string
let teacherClassBUserId: string
let studentA1: string // classA
let studentB1: string // classB — another teacher's student
let badgeIdManual = ""
let badgeIdStar = ""
let badgeIdHonour = ""
let classA = ""
let classB = ""
const school = { id: "school" }

const seedSession = async (classRoomId: string, iso: string) =>
  db.attendanceSession.create({ data: { schoolId: school.id, classRoomId, date: new Date(iso), status: "SUBMITTED" } })

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: school.id, name: "C4 school", nameAr: "مدرسة C4", code: "C4" } })
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId: school.id, level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.academicYear.create({ data: { id: "year", schoolId: school.id, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  const [a, b] = await Promise.all([
    db.classRoom.create({ data: { schoolId: school.id, academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A" } }),
    db.classRoom.create({ data: { schoolId: school.id, academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - B", nameAr: "الصف 1 - ب", section: "B" } }),
  ])
  classA = a.id
  classB = b.id

  teacherClassAUserId = await signInAs("TEACHER")
  await db.employee.create({ data: { id: "emp-a", schoolId: school.id, employeeNo: "T-A", fullName: "Teacher A", position: "Teacher", hireDate: DAY, isTeacher: true, userId: teacherClassAUserId } })
  await db.classRoom.update({ where: { id: a.id }, data: { homeroomTeacherId: "emp-a" } })
  teacherClassBUserId = await signInAs("TEACHER")
  await db.employee.create({ data: { id: "emp-b", schoolId: school.id, employeeNo: "T-B", fullName: "Teacher B", position: "Teacher", hireDate: DAY, isTeacher: true, userId: teacherClassBUserId } })
  await db.classRoom.update({ where: { id: b.id }, data: { homeroomTeacherId: "emp-b" } })

  const mkStudent = async (studentNo: string, classRoomId: string, fullName: string) =>
    db.student.create({
      data: {
        schoolId: school.id, studentNo, fullName, gender: "MALE", dateOfBirth: new Date("2012-01-01"),
        currentClassRoomId: classRoomId,
        enrollments: { create: { classRoomId, academicYearId: "year", status: "ACTIVE" } },
      },
    })
  studentA1 = (await mkStudent("FAYA-STU-C401", a.id, "C4 Star")).id
  studentB1 = (await mkStudent("FAYA-STU-C402", b.id, "C4 Other")).id

  const star = await db.badgeDefinition.create({ data: { schoolId: school.id, code: "C4_STAR", name: "Attendance star", nameAr: "نجم الحضور", rule: "ATTENDANCE_PCT", threshold: 95 } })
  const honour = await db.badgeDefinition.create({ data: { schoolId: school.id, code: "C4_HONOUR", name: "Honour roll", nameAr: "لوحة الشرف", rule: "GRADE_AVG", threshold: 90 } })
  const manual = await db.badgeDefinition.create({ data: { schoolId: school.id, code: "C4_MANUAL", name: "Teacher's award", nameAr: "جائزة المعلم" } })
  badgeIdStar = star.id
  badgeIdHonour = honour.id
  badgeIdManual = manual.id

  await signInAs("TEACHER", teacherClassAUserId)
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const award = (studentId: string, body: unknown) =>
  call(studentBadgesPOST, `/x/${studentId}`, { method: "POST", params: { id: studentId }, body })

it("C4: a teacher of the student's current class gives a badge — with a required reason", async () => {
  // Without a reason: 422 (the old code accepted a reasonless award).
  const noReason = await award(studentA1, { badgeId: badgeIdManual })
  expect(noReason.status).toBe(422)

  // The old code answered 403 for every teacher.
  const ok = await award(studentA1, { badgeId: badgeIdManual, note: "Won the class science contest" })
  expect(ok.status).toBe(201)

  // A teacher of ANOTHER class is refused.
  await signInAs("TEACHER", teacherClassBUserId)
  const notMine = await award(studentA1, { badgeId: badgeIdManual, note: "Not my student" })
  expect(notMine.status).toBe(403)
})

it("C4: taking a badge back keeps the row with who and when, and the sync never re-awards it", async () => {
  await signInAs("TEACHER", teacherClassAUserId)
  const revoke = await call(studentBadgeDELETE, `/x/${studentA1}/${badgeIdManual}`, { params: { id: studentA1, badgeId: badgeIdManual } })
  expect(revoke.status).toBe(200)

  // The row stays, with the revoker's id and timestamp.
  const kept = await db.studentBadge.findUniqueOrThrow({ where: { studentId_badgeId: { studentId: studentA1, badgeId: badgeIdManual } } })
  expect(kept.revokedAt).not.toBeNull()
  expect(kept.revokedById).not.toBeNull()

  // The shelf (and the family payloads) show only held badges.
  const shelf = await call(studentBadgesGET, `/x/${studentA1}`, { params: { id: studentA1 } })
  expect(shelf.data.items).toHaveLength(0)

  // The sync never gives a taken-back badge again automatically.
  const res = await syncSchoolBadges(school.id)
  expect(res.created).toBe(0)
  const still = await db.studentBadge.findUniqueOrThrow({ where: { studentId_badgeId: { studentId: studentA1, badgeId: badgeIdManual } } })
  expect(still.revokedAt).not.toBeNull()

  // Giving it again by hand revives the row.
  await signInAs("TEACHER", teacherClassAUserId)
  const revive = await award(studentA1, { badgeId: badgeIdManual, note: "Earned it back" })
  expect(revive.status).toBe(200)
  const revived = await db.studentBadge.findUniqueOrThrow({ where: { studentId_badgeId: { studentId: studentA1, badgeId: badgeIdManual } } })
  expect(revived.revokedAt).toBeNull()
  expect(revived.revokedById).toBeNull()
})

it("C4: a definition can be created without descriptions — the screen sends null", async () => {
  await signInAs("SCHOOL_ADMIN")
  const res = await call(definitionsPOST, "/x", {
    method: "POST",
    body: { code: "C4_NULL_DESC", name: "Kindness", nameAr: "اللطف", description: null, descriptionAr: null },
  })
  expect(res.status).toBe(201)
  expect(res.data.description).toBeNull()
})

it("C4: families cannot list badge definitions or holder counts", async () => {
  await signInAs("PARENT")
  expect((await call(definitionsGET, "/x")).status).toBe(403)
  await signInAs("STUDENT")
  expect((await call(definitionsGET, "/x")).status).toBe(403)
})

it("C4: 19 counted attendance days never earn the 95% badge — the 20th day can", async () => {
  // 19 perfect days: the old engine awarded the star here; the new one has
  // no attendance percentage at all below 20 counted days.
  for (let i = 1; i <= 19; i++) {
    const s = await seedSession(classA, `2026-11-${String(i).padStart(2, "0")}T08:00:00.000Z`)
    await db.attendanceRecord.create({ data: { sessionId: s.id, studentId: studentA1, status: "PRESENT" } })
  }
  let res = await syncSchoolBadges(school.id)
  expect(res.created).toBe(0)
  expect(await db.studentBadge.count({ where: { studentId: studentA1, badgeId: badgeIdStar } })).toBe(0)

  // The 20th day: 20 counted days at 100% → the star is earned.
  const s20 = await seedSession(classA, "2026-11-20T08:00:00.000Z")
  await db.attendanceRecord.create({ data: { sessionId: s20.id, studentId: studentA1, status: "PRESENT" } })
  res = await syncSchoolBadges(school.id)
  expect(res.created).toBe(1)
  expect(await db.studentBadge.count({ where: { studentId: studentA1, badgeId: badgeIdStar } })).toBe(1)
})

it("C4: two marks never earn a grade-average badge — the third mark can", async () => {
  const term = await db.term.create({ data: { academicYearId: "year", name: "Term 1", nameAr: "الفصل 1", startDate: DAY, endDate: new Date("2026-12-31"), isActive: true } })
  const subject = await db.subject.create({ data: { schoolId: school.id, code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })
  const classSubject = await db.classSubject.create({ data: { classRoomId: classB, subjectId: subject.id } })

  // B1: 20 perfect attendance days so the star is earned and out of the way;
  // only the honour badge (grade average) is under test here.
  for (let i = 1; i <= 20; i++) {
    const s = await seedSession(classB, `2026-12-${String(i).padStart(2, "0")}T08:00:00.000Z`)
    await db.attendanceRecord.create({ data: { sessionId: s.id, studentId: studentB1, status: "PRESENT" } })
  }

  // Two perfect marks: a 100% average, but below the 3-mark minimum.
  for (let i = 0; i < 2; i++) {
    await db.gradeRecord.create({ data: { termId: term.id, studentId: studentB1, classSubjectId: classSubject.id, score: 100, maxScore: 100 } })
  }
  await syncSchoolBadges(school.id)
  expect(await db.studentBadge.count({ where: { studentId: studentB1, badgeId: badgeIdHonour } })).toBe(0)

  // The third mark unlocks the badge.
  await db.gradeRecord.create({ data: { termId: term.id, studentId: studentB1, classSubjectId: classSubject.id, score: 100, maxScore: 100 } })
  await syncSchoolBadges(school.id)
  expect(await db.studentBadge.count({ where: { studentId: studentB1, badgeId: badgeIdHonour } })).toBe(1)
})

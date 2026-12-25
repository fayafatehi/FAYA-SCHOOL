// FUT-09 — achievement badges. The rules engine is deterministic and
// idempotent: only SUBMITTED sessions count, attended = PRESENT + LATE,
// EXCUSED subtracts from the effective total, a student with no effective
// records never qualifies (no fake 0%/100%), a misconfigured badge (unknown
// rule, junk threshold) can never award itself, a re-sync never double-awards,
// and a student whose numbers later drop keeps what they earned.

import { createTestDatabase, headersMock, jsonRequest, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { GET as definitionsGET, POST as definitionsPOST } from "@/app/api/v1/badges/definitions/route"
import { PATCH as definitionsPATCH, DELETE as definitionsDELETE } from "@/app/api/v1/badges/definitions/[id]/route"
import { POST as syncPOST } from "@/app/api/v1/badges/sync/route"
import { GET as studentBadgesGET, POST as studentBadgesPOST } from "@/app/api/v1/students/[id]/badges/route"
import { DELETE as studentBadgeDELETE } from "@/app/api/v1/students/[id]/badges/[badgeId]/route"
import { evaluateBadgeRules, syncSchoolBadges, collectStudentStats, type StudentStats } from "@/lib/badges"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let studentA1: string // strong: 100% attendance (20 counted days) + 100% grades (3 marks) → both rule badges
let studentA2: string // weak: nothing → never qualifies
let studentB1: string // 50% attendance (20 counted days) → no badge
let studentA1UserId: string
let parentA1UserId: string
let parentOtherUserId: string
let teacherClassAUserId: string // homeroom teacher of classA — may award its students
let teacherClassBUserId: string // homeroom teacher of classB — may NOT award classA students
let badgeIdStar = ""
let badgeIdHonour = ""
let badgeIdManual = ""
let badgeIdJunkRule = ""
let badgeIdJunkThreshold = ""
let classA = ""
let classB = ""
const school = { id: "school" }

const seedSession = async (classRoomId: string, iso: string) =>
  db.attendanceSession.create({ data: { schoolId: school.id, classRoomId, date: new Date(iso), status: "SUBMITTED" } })

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: school.id, name: "Badge school", nameAr: "مدرسة", code: "B" } })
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

  // Two homeroom teachers, one per class — the C4 award rule needs a teacher
  // of the student's CURRENT class.
  teacherClassAUserId = await signInAs("TEACHER")
  await db.employee.create({ data: { id: "emp-teacher-a", schoolId: school.id, employeeNo: "T-A", fullName: "Teacher A", position: "Teacher", hireDate: DAY, isTeacher: true, userId: teacherClassAUserId } })
  await db.classRoom.update({ where: { id: classA }, data: { homeroomTeacherId: "emp-teacher-a" } })
  teacherClassBUserId = await signInAs("TEACHER")
  await db.employee.create({ data: { id: "emp-teacher-b", schoolId: school.id, employeeNo: "T-B", fullName: "Teacher B", position: "Teacher", hireDate: DAY, isTeacher: true, userId: teacherClassBUserId } })
  await db.classRoom.update({ where: { id: classB }, data: { homeroomTeacherId: "emp-teacher-b" } })

  const mkStudent = async (studentNo: string, classRoomId: string, fullName: string, userId?: string) =>
    db.student.create({
      data: {
        schoolId: school.id, studentNo, fullName, gender: "MALE", dateOfBirth: new Date("2012-01-01"),
        currentClassRoomId: classRoomId, ...(userId ? { userId } : {}),
        enrollments: { create: { classRoomId, academicYearId: "year", status: "ACTIVE" } },
      },
    })

  studentA1UserId = await signInAs("STUDENT")
  studentA1 = (await mkStudent("FAYA-STU-B001", classA, "Badge Star", studentA1UserId)).id
  studentA2 = (await mkStudent("FAYA-STU-B002", classA, "Badge Quiet")).id
  studentB1 = (await mkStudent("FAYA-STU-B003", classB, "Badge Other")).id

  parentA1UserId = await signInAs("PARENT")
  const guardian = await db.guardian.create({ data: { userId: parentA1UserId, fullName: "Star Parent", phone: "+967-777-000-001", relationship: "FATHER" } })
  await db.studentGuardian.create({ data: { studentId: studentA1, guardianId: guardian.id, isPrimary: true } })
  parentOtherUserId = await signInAs("PARENT")
  const other = await db.guardian.create({ data: { userId: parentOtherUserId, fullName: "Other Parent", phone: "+967-777-000-002", relationship: "MOTHER" } })
  await db.studentGuardian.create({ data: { studentId: studentB1, guardianId: other.id, isPrimary: true } })

  // Term + three perfect marks for A1 (grade avg 100 — C4 needs ≥ 3 marks).
  const term = await db.term.create({ data: { academicYearId: "year", name: "Term 1", nameAr: "الفصل 1", startDate: DAY, endDate: new Date("2026-12-31"), isActive: true } })
  const subject = await db.subject.create({ data: { schoolId: school.id, code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })
  const classSubject = await db.classSubject.create({ data: { classRoomId: classA, subjectId: subject.id } })
  for (let i = 0; i < 3; i++) {
    await db.gradeRecord.create({ data: { termId: term.id, studentId: studentA1, classSubjectId: classSubject.id, score: 100, maxScore: 100 } })
  }

  // C4: a rule badge needs enough data — 20 counted attendance days and 3
  // marks. A1: 20 PRESENT days → 100%. B1: 10 PRESENT + 10 ABSENT → 50%.
  for (let i = 1; i <= 20; i++) {
    const day = String(i).padStart(2, "0")
    const sA = await seedSession(classA, `2026-12-${day}T08:00:00.000Z`)
    await db.attendanceRecord.create({ data: { sessionId: sA.id, studentId: studentA1, status: "PRESENT" } })
    const sB = await seedSession(classB, `2026-12-${day}T08:00:00.000Z`)
    await db.attendanceRecord.create({ data: { sessionId: sB.id, studentId: studentB1, status: i <= 10 ? "PRESENT" : "ABSENT" } })
  }

  // Definitions: two auto rules, one manual, one with an unknown rule, one with a junk threshold.
  const star = await db.badgeDefinition.create({ data: { schoolId: school.id, code: "ATTENDANCE_STAR", name: "Attendance star", nameAr: "نجم الحضور", rule: "ATTENDANCE_PCT", threshold: 95 } })
  const honour = await db.badgeDefinition.create({ data: { schoolId: school.id, code: "HONOUR_ROLL", name: "Honour roll", nameAr: "لوحة الشرف", rule: "GRADE_AVG", threshold: 90 } })
  const manual = await db.badgeDefinition.create({ data: { schoolId: school.id, code: "PRINCIPAL_AWARD", name: "Principal's award", nameAr: "جائزة المدير" } })
  const junkRule = await db.badgeDefinition.create({ data: { schoolId: school.id, code: "JUNK_RULE", name: "Junk rule", nameAr: "قاعدة فاسدة", rule: "NOT_A_RULE", threshold: 5 } })
  const junkThreshold = await db.badgeDefinition.create({ data: { schoolId: school.id, code: "JUNK_THRESHOLD", name: "Junk threshold", nameAr: "حد فاسد", rule: "ATTENDANCE_PCT", threshold: 0 } })
  badgeIdStar = star.id
  badgeIdHonour = honour.id
  badgeIdManual = manual.id
  badgeIdJunkRule = junkRule.id
  badgeIdJunkThreshold = junkThreshold.id

  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

// ------------------------------------------------------------------ pure rules

describe("evaluateBadgeRules (pure)", () => {
  const defs = [
    { id: "star", code: "ATTENDANCE_STAR", rule: "ATTENDANCE_PCT", threshold: 95 },
    { id: "honour", code: "HONOUR_ROLL", rule: "GRADE_AVG", threshold: 90 },
    { id: "junk", code: "JUNK", rule: "NOT_A_RULE", threshold: 1 },
    { id: "zero", code: "ZERO", rule: "LIBRARY_LOANS", threshold: 0 },
    { id: "manual", code: "MANUAL", rule: null, threshold: null },
  ]
  const strong: StudentStats = { attendancePct: 100, gradeAvg: 90, homeworkOnTime: 0, libraryLoans: 0 }
  const edge: StudentStats = { attendancePct: 94.9, gradeAvg: 89.9, homeworkOnTime: 0, libraryLoans: 0 }
  const empty: StudentStats = { attendancePct: null, gradeAvg: null, homeworkOnTime: null, libraryLoans: null }

  it("qualifies at exactly the threshold (inclusive) and not below", () => {
    expect(evaluateBadgeRules(defs, strong).sort()).toEqual(["honour", "star"])
    expect(evaluateBadgeRules(defs, edge)).toEqual([])
  })
  it("a missing number never qualifies — no data, not zero", () => {
    expect(evaluateBadgeRules(defs, empty)).toEqual([])
  })
  it("an unknown rule, a zero threshold and a manual badge can never self-award", () => {
    expect(evaluateBadgeRules(defs, { attendancePct: 100, gradeAvg: 100, homeworkOnTime: 99, libraryLoans: 99 }).sort()).toEqual(["honour", "star"])
  })
})

// ------------------------------------------------------------------ sync engine

describe("syncSchoolBadges (database)", () => {
  it("awards exactly the earned rule badges and nothing else", async () => {
    const res = await syncSchoolBadges(school.id)
    expect(res.evaluated).toBe(3)
    expect(res.created).toBe(2) // A1: attendance star + honour roll
    const held = await db.studentBadge.findMany({ where: { studentId: studentA1 }, select: { badgeId: true } })
    expect(held.map((h) => h.badgeId).sort()).toEqual([badgeIdHonour, badgeIdStar].sort())
    expect(await db.studentBadge.count({ where: { studentId: studentA2 } })).toBe(0)
    expect(await db.studentBadge.count({ where: { studentId: studentB1 } })).toBe(0)
    expect(await db.studentBadge.count({ where: { badgeId: badgeIdJunkRule } })).toBe(0)
    expect(await db.studentBadge.count({ where: { badgeId: badgeIdJunkThreshold } })).toBe(0)
  })

  it("is idempotent: a second sync creates nothing", async () => {
    const res = await syncSchoolBadges(school.id)
    expect(res.created).toBe(0)
  })

  it("a student whose numbers later drop keeps the earned badge", async () => {
    // A1 misses six more sessions: 20 PRESENT + 6 ABSENT → 76.9% (< 95).
    for (let i = 21; i <= 26; i++) {
      const s = await seedSession(classA, `2026-12-${String(i).padStart(2, "0")}T08:00:00.000Z`)
      await db.attendanceRecord.create({ data: { sessionId: s.id, studentId: studentA1, status: "ABSENT" } })
    }
    const stats = await collectStudentStats(studentA1, school.id)
    expect(stats.attendancePct).toBe(76.9)
    const res = await syncSchoolBadges(school.id)
    expect(res.created).toBe(0)
    expect(await db.studentBadge.count({ where: { studentId: studentA1, badgeId: badgeIdStar } })).toBe(1)
  })
})

// ------------------------------------------------------------------ APIs

describe("badge APIs", () => {
  it("definitions need a session", async () => {
    signOut()
    const res = await call(definitionsGET, "/x")
    expect(res.status).toBe(401)
    await signInAs("SCHOOL_ADMIN")
  })

  it("families cannot read the definitions; staff can (C4)", async () => {
    await signInAs("STUDENT")
    const studentRes = await call(definitionsGET, "/x")
    expect(studentRes.status).toBe(403)
    await signInAs("PARENT", parentA1UserId)
    const parentRes = await call(definitionsGET, "/x")
    expect(parentRes.status).toBe(403)
    await signInAs("SCHOOL_ADMIN")
    const res = await call(definitionsGET, "/x")
    expect(res.status).toBe(200)
    expect(res.data.items).toHaveLength(5)
  })

  it("only academic:manage may define badges; teachers are refused", async () => {
    await signInAs("TEACHER")
    const teacherRes = await call(definitionsPOST, "/x", { method: "POST", body: { code: "TEACHER_BADGE", name: "No", nameAr: "لا" } })
    expect(teacherRes.status).toBe(403)
    await signInAs("SCHOOL_ADMIN")
    const res = await call(definitionsPOST, "/x", { method: "POST", body: { code: "SPELL_BEE", name: "Spelling bee winner", nameAr: "فائز مسابقة الإملاء", rule: "LIBRARY_LOANS", threshold: 5 } })
    expect(res.status).toBe(201)
  })

  it("a duplicate code and a rule without a threshold are rejected", async () => {
    const dup = await call(definitionsPOST, "/x", { method: "POST", body: { code: "SPELL_BEE", name: "Again", nameAr: "مرة أخرى" } })
    expect(dup.status).toBe(409)
    const bad = await call(definitionsPOST, "/x", { method: "POST", body: { code: "NO_THRESHOLD", name: "Bad", nameAr: "فاسد", rule: "GRADE_AVG" } })
    expect(bad.status).toBe(422)
    const bad2 = await call(definitionsPOST, "/x", { method: "POST", body: { code: "ONLY_THRESHOLD", name: "Bad", nameAr: "فاسد", threshold: 10 } })
    expect(bad2.status).toBe(422)
  })

  it("deactivation works; deleting an awarded badge is refused, an unawarded one is deleted", async () => {
    const patch = await call(definitionsPATCH, "/x", { method: "PATCH", params: { id: badgeIdManual }, body: { isActive: false } })
    expect(patch.status).toBe(200)
    expect(patch.data.isActive).toBe(false)
    // Restore it: the manual-award test below awards this badge.
    const restore = await call(definitionsPATCH, "/x", { method: "PATCH", params: { id: badgeIdManual }, body: { isActive: true } })
    expect(restore.status).toBe(200)

    const delAwarded = await call(definitionsDELETE, `/x/${badgeIdStar}`, { params: { id: badgeIdStar } })
    expect(delAwarded.status).toBe(409)

    const fresh = await db.badgeDefinition.create({ data: { schoolId: school.id, code: "DELETABLE", name: "Deletable", nameAr: "قابل للحذف" } })
    const del = await call(definitionsDELETE, `/x/${fresh.id}`, { params: { id: fresh.id } })
    expect(del.status).toBe(200)
  })

  it("the sync endpoint is academic:manage only", async () => {
    await signInAs("TEACHER")
    const teacherRes = await call(syncPOST, "/x", { method: "POST" })
    expect(teacherRes.status).toBe(403)
    await signInAs("SCHOOL_ADMIN")
    const res = await call(syncPOST, "/x", { method: "POST" })
    expect(res.status).toBe(200)
    expect(res.data.created).toBe(0) // everything already synced above
    expect(res.data.evaluated).toBe(3)
  })

  it("a parent reads their child's badges, not another family's", async () => {
    await signInAs("PARENT", parentA1UserId)
    const own = await call(studentBadgesGET, `/x/${studentA1}`, { params: { id: studentA1 } })
    expect(own.status).toBe(200)
    expect(own.data.items).toHaveLength(2)
    await signInAs("PARENT", parentOtherUserId)
    const foreign = await call(studentBadgesGET, `/x/${studentA1}`, { params: { id: studentA1 } })
    expect(foreign.status).toBe(403)
  })

  it("a student reads their own shelf", async () => {
    await signInAs("STUDENT", studentA1UserId)
    const res = await call(studentBadgesGET, `/x/${studentA1}`, { params: { id: studentA1 } })
    expect(res.status).toBe(200)
    expect(res.data.items).toHaveLength(2)
  })

  it("who may give: a teacher of the student's current class (with a reason), admins always, others never", async () => {
    // A teacher with NO staff profile is refused outright.
    await signInAs("TEACHER")
    const noProfile = await call(studentBadgesPOST, `/x/${studentA2}`, { method: "POST", params: { id: studentA2 }, body: { badgeId: badgeIdManual, note: "Great effort" } })
    expect(noProfile.status).toBe(403)

    // The classA homeroom teacher may award their own student — but a badge
    // given by hand NEEDS a reason.
    await signInAs("TEACHER", teacherClassAUserId)
    const noReason = await call(studentBadgesPOST, `/x/${studentA2}`, { method: "POST", params: { id: studentA2 }, body: { badgeId: badgeIdManual } })
    expect(noReason.status).toBe(422)
    const ok = await call(studentBadgesPOST, `/x/${studentA2}`, { method: "POST", params: { id: studentA2 }, body: { badgeId: badgeIdManual, note: "Great effort" } })
    expect(ok.status).toBe(201)
    const dup = await call(studentBadgesPOST, `/x/${studentA2}`, { method: "POST", params: { id: studentA2 }, body: { badgeId: badgeIdManual, note: "Again" } })
    expect(dup.status).toBe(409)

    // The classB teacher may not award a classA student.
    await signInAs("TEACHER", teacherClassBUserId)
    const otherClass = await call(studentBadgesPOST, `/x/${studentA2}`, { method: "POST", params: { id: studentA2 }, body: { badgeId: badgeIdManual, note: "Not mine" } })
    expect(otherClass.status).toBe(403)

    // A portal admin awards anyone — the classB student here.
    await signInAs("SCHOOL_ADMIN")
    const admin = await call(studentBadgesPOST, `/x/${studentB1}`, { method: "POST", params: { id: studentB1 }, body: { badgeId: badgeIdManual, note: "Principal's pick" } })
    expect(admin.status).toBe(201)
  })

  it("a manual award survives a re-sync; taking it back keeps the row and the sync never re-awards (C4)", async () => {
    const res = await syncSchoolBadges(school.id)
    expect(res.created).toBe(0)
    expect(await db.studentBadge.count({ where: { studentId: studentA2, badgeId: badgeIdManual } })).toBe(1)

    await signInAs("TEACHER", teacherClassAUserId)
    const del = await call(studentBadgeDELETE, `/x/${studentA2}/${badgeIdManual}`, { params: { id: studentA2, badgeId: badgeIdManual } })
    expect(del.status).toBe(200)
    // The row STAYS, with who took it back and when.
    const kept = await db.studentBadge.findUniqueOrThrow({ where: { studentId_badgeId: { studentId: studentA2, badgeId: badgeIdManual } } })
    expect(kept.revokedAt).not.toBeNull()
    expect(kept.revokedById).not.toBeNull()
    // A second take-back is refused — it is already taken back.
    const again = await call(studentBadgeDELETE, `/x/${studentA2}/${badgeIdManual}`, { params: { id: studentA2, badgeId: badgeIdManual } })
    expect(again.status).toBe(422)
    // The shelf no longer shows it.
    const shelf = await call(studentBadgesGET, `/x/${studentA2}`, { params: { id: studentA2 } })
    expect(shelf.data.items).toHaveLength(0)
    // The sync never gives it again automatically.
    const sync = await syncSchoolBadges(school.id)
    expect(sync.created).toBe(0)
    expect(await db.studentBadge.count({ where: { studentId: studentA2, badgeId: badgeIdManual } })).toBe(1)
    expect((await db.studentBadge.findUniqueOrThrow({ where: { studentId_badgeId: { studentId: studentA2, badgeId: badgeIdManual } } })).revokedAt).not.toBeNull()
    // Giving it again BY HAND revives the row.
    const revive = await call(studentBadgesPOST, `/x/${studentA2}`, { method: "POST", params: { id: studentA2 }, body: { badgeId: badgeIdManual, note: "Earned it back" } })
    expect(revive.status).toBe(200)
    const revivedRow = await db.studentBadge.findUniqueOrThrow({ where: { studentId_badgeId: { studentId: studentA2, badgeId: badgeIdManual } } })
    expect(revivedRow.revokedAt).toBeNull()
    expect(revivedRow.revokedById).toBeNull()
    expect((await call(studentBadgesGET, `/x/${studentA2}`, { params: { id: studentA2 } })).data.items).toHaveLength(1)
  })

  it("the raw request shape still answers (jsonRequest reaches the handler)", async () => {
    await signInAs("SCHOOL_ADMIN")
    const res = await definitionsGET(jsonRequest("/x"))
    expect(res.status).toBe(200)
  })
})

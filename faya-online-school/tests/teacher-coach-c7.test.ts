// C7 — the teacher coach only coaches what the viewer teaches. A subject
// teacher sees their own subjects of the class (the homeroom teacher sees
// every subject of the class); the suggested step names only those subjects;
// and each shown subject names its review content — the student's lowest-
// scored graded assignment, or the published exam title when no graded
// homework exists.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { GET as teacherCoachGET } from "@/app/api/v1/assistant/teacher-coach/route"
import { buildTeacherCoaching } from "@/lib/teacher-coach"
import { buildStudyCoachCards } from "@/lib/study-coach"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let subjectTeacherUser = ""
let homeroomTeacherUser = ""
let strugglingId = ""
let classC = ""
let mathId = ""
let socialId = ""

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "Coach school", nameAr: "مدرسة", code: "C" } })
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId: "school", level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.academicYear.create({ data: { id: "year", schoolId: "school", name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  const c = await db.classRoom.create({ data: { schoolId: "school", academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - C", nameAr: "الصف 1 - ج", section: "C" } })
  classC = c.id
  const term = await db.term.create({ data: { academicYearId: "year", name: "Term 1", nameAr: "الفصل 1", startDate: DAY, endDate: new Date("2026-12-31"), isActive: true } })
  const [math, art, social] = await Promise.all(
    ["MATH", "ART", "SOCIAL"].map((code) =>
      db.subject.create({
        data: { schoolId: "school", code, name: code === "MATH" ? "Mathematics" : code === "ART" ? "Art" : "Social Studies", nameAr: code === "MATH" ? "الرياضيات" : code === "ART" ? "الفنون" : "الاجتماعيات" },
      })
    )
  )
  mathId = math.id
  socialId = social.id

  // The subject teacher: teaches Mathematics in class C only.
  subjectTeacherUser = await signInAs("TEACHER")
  await db.employee.create({
    data: { id: "emp-subject", schoolId: "school", employeeNo: "T7-1", fullName: "Subject Teacher", position: "Teacher", hireDate: DAY, isTeacher: true, userId: subjectTeacherUser },
  })
  await db.classSubject.create({ data: { classRoomId: classC, subjectId: math.id, teacherId: "emp-subject" } })
  // The homeroom teacher: homeroom of class C, teaches nothing there.
  homeroomTeacherUser = await signInAs("TEACHER")
  await db.employee.create({
    data: { id: "emp-homeroom", schoolId: "school", employeeNo: "T7-2", fullName: "Homeroom Teacher", position: "Teacher", hireDate: DAY, isTeacher: true, userId: homeroomTeacherUser },
  })
  await db.classRoom.update({ where: { id: classC }, data: { homeroomTeacherId: "emp-homeroom" } })
  // Art and Social Studies belong to a third teacher.
  await db.employee.create({ data: { id: "emp-art", schoolId: "school", employeeNo: "T7-3", fullName: "Art Teacher", position: "Teacher", hireDate: DAY, isTeacher: true } })
  await db.classSubject.create({ data: { classRoomId: classC, subjectId: art.id, teacherId: "emp-art" } })
  await db.classSubject.create({ data: { classRoomId: classC, subjectId: social.id, teacherId: "emp-art" } })

  strugglingId = (
    await db.student.create({
      data: { schoolId: "school", studentNo: "FAYA-STU-7100", fullName: "Struggling Kid", fullNameAr: "طالب متعثر", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: classC },
    })
  ).id
  const csMath = await db.classSubject.findFirstOrThrow({ where: { classRoomId: classC, subjectId: math.id } })
  const csArt = await db.classSubject.findFirstOrThrow({ where: { classRoomId: classC, subjectId: art.id } })
  const csSocial = await db.classSubject.findFirstOrThrow({ where: { classRoomId: classC, subjectId: social.id } })

  // Two past-due Mathematics homework the student never handed in (the
  // OVERDUE + MISSING signals) — and both graded through the submission
  // source: the LOWER one must be the named review content.
  const [aFractions, aDecimals] = await Promise.all([
    db.assignment.create({ data: { schoolId: "school", classRoomId: classC, subjectId: math.id, teacherId: "emp-subject", title: "Fractions homework", titleAr: "واجب الكسور", dueDate: DAY, status: "PUBLISHED" } }),
    db.assignment.create({ data: { schoolId: "school", classRoomId: classC, subjectId: math.id, teacherId: "emp-subject", title: "Decimals quiz", titleAr: "اختبار الكسور العشرية", dueDate: DAY, status: "PUBLISHED" } }),
  ])
  // A PUBLISHED Art exam graded the student; the Social Studies grade was
  // entered by hand (no source at all).
  const artExam = await db.exam.create({
    data: { schoolId: "school", termId: term.id, classRoomId: classC, subjectId: art.id, title: "Arts mid exam", titleAr: "اختبار الفنون", examDate: DAY, status: "PUBLISHED" },
  })
  await db.gradeRecord.createMany({
    data: [
      { termId: term.id, studentId: strugglingId, classSubjectId: csMath.id, score: 40, maxScore: 100, sourceKey: `submission:${aFractions.id}:${strugglingId}` },
      { termId: term.id, studentId: strugglingId, classSubjectId: csMath.id, score: 30, maxScore: 100, sourceKey: `submission:${aDecimals.id}:${strugglingId}` },
      { termId: term.id, studentId: strugglingId, classSubjectId: csArt.id, score: 60, maxScore: 100, sourceKey: `exam:${artExam.id}:${strugglingId}` },
      { termId: term.id, studentId: strugglingId, classSubjectId: csArt.id, score: 20, maxScore: 100 },
      { termId: term.id, studentId: strugglingId, classSubjectId: csSocial.id, score: 50, maxScore: 100 },
    ],
  })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("C7 — the teacher coach coaches only its own subjects", () => {
  it("a subject teacher sees only their subject, with its graded review content", async () => {
    await signInAs("TEACHER", subjectTeacherUser)
    const res = await call(teacherCoachGET, "/x")
    expect(res.status).toBe(200)
    const row = res.data.students.find((s: { studentId: string }) => s.studentId === strugglingId)
    expect(row).toBeDefined()
    expect(row.weakestSubjects.map((s: { name: string }) => s.name)).toEqual(["Mathematics"])
    // The named review content is the LOWEST-scored graded assignment.
    expect(row.weakestSubjects[0].review).toEqual({ title: "Decimals quiz", titleAr: "اختبار الكسور العشرية" })
  })

  it("the homeroom teacher sees every subject of the class", async () => {
    await signInAs("TEACHER", homeroomTeacherUser)
    const res = await call(teacherCoachGET, "/x")
    const row = res.data.students.find((s: { studentId: string }) => s.studentId === strugglingId)
    expect(row.weakestSubjects.map((s: { name: string }) => s.name)).toEqual(["Mathematics", "Art"])
    expect(row.weakestSubjects[0].review).toEqual({ title: "Decimals quiz", titleAr: "اختبار الكسور العشرية" })
    // Art's lowest grade was hand-entered (20, no source) — the graded exam
    // still names the review content.
    expect(row.weakestSubjects[1].review).toEqual({ title: "Arts mid exam", titleAr: "اختبار الفنون" })
  })

  it("the suggested step names only subjects the viewer teaches (library)", async () => {
    const refs = await db.student.findMany({
      where: { id: strugglingId },
      select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
    })
    const cards = await buildStudyCoachCards(
      refs.map((r) => ({ id: r.id, studentNo: r.studentNo, fullName: r.fullName, fullNameAr: r.fullNameAr, currentClass: r.currentClass })),
      { allowedSubjectIdsByStudent: new Map([[strugglingId, new Set([mathId])]]) }
    )
    const lowGrades = cards[0].actions.find((a) => a.code === "LOW_GRADES")
    expect(lowGrades).toBeDefined()
    expect(lowGrades!.text).toContain("Mathematics")
    expect(lowGrades!.text).not.toContain("Art")
    expect(lowGrades!.text).not.toContain("Social Studies")
  })

  it("a weak subject without graded homework or exam names nothing (library)", async () => {
    const refs = await db.student.findMany({
      where: { id: strugglingId },
      select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
    })
    const cards = await buildStudyCoachCards(
      refs.map((r) => ({ id: r.id, studentNo: r.studentNo, fullName: r.fullName, fullNameAr: r.fullNameAr, currentClass: r.currentClass })),
      { allowedSubjectIdsByStudent: new Map([[strugglingId, new Set([socialId])]]) }
    )
    expect(cards[0].weakestSubjects).toHaveLength(1)
    expect(cards[0].weakestSubjects[0].name).toBe("Social Studies")
    expect(cards[0].weakestSubjects[0].review).toBeNull()
  })

  it("an empty allowed set shows no subject at all (strict)", async () => {
    const refs = await db.student.findMany({
      where: { id: strugglingId },
      select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
    })
    const res = await buildTeacherCoaching(refs, 10, { allowedSubjectIdsByClass: new Map([[classC, new Set()]]) })
    expect(res.students).toHaveLength(1)
    expect(res.students[0].weakestSubjects).toEqual([])
    expect(res.students[0].topAction?.text).not.toContain("Mathematics")
  })
})

// C8 — lesson plans. The plan starts from the timetable and the class's course
// lessons (the draft), only the plan's teacher and portal admins may open or
// change it, a teacher cannot plan a lesson they do not teach, one plan exists
// per class-subject-day, and students/parents are refused outright.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { GET as listGET, POST as createPOST } from "@/app/api/v1/lesson-plans/route"
import { GET as draftGET } from "@/app/api/v1/lesson-plans/draft/route"
import { GET as oneGET, PATCH as onePATCH, DELETE as oneDELETE } from "@/app/api/v1/lesson-plans/[id]/route"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
// 2026-12-24 is a Thursday (dayOfWeek 4, a Yemen school day).
const DATE = "2026-12-24"
const DATE2 = "2026-12-27" // Sunday

let teacherUser = ""
let otherTeacherUser = ""
let adminUser = ""
let classC = ""
let mathId = ""
let artId = ""
let mathPlanId = ""
let artPlanId = ""
const courseLessonTitles: string[] = []

async function createPlan(body: Record<string, unknown>) {
  const res = await call(createPOST, "/x", { method: "POST", body })
  return { status: res.status, data: res.data as { plan: { id: string; date: string } } | undefined, error: res.error as { code: string } | undefined }
}

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "Plan school", nameAr: "مدرسة التحضير", code: "P" } })
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId: "school", level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.academicYear.create({ data: { id: "year", schoolId: "school", name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  const c = await db.classRoom.create({ data: { id: "classC", schoolId: "school", academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - C", nameAr: "الصف 1 - ج", section: "C" } })
  classC = c.id
  const [math, art] = await Promise.all([
    db.subject.create({ data: { id: "math", schoolId: "school", code: "MATH", name: "Mathematics", nameAr: "الرياضيات" } }),
    db.subject.create({ data: { id: "art", schoolId: "school", code: "ART", name: "Art", nameAr: "الفنون" } }),
  ])
  mathId = math.id
  artId = art.id

  teacherUser = await signInAs("TEACHER")
  await db.employee.create({
    data: { id: "emp-plan", schoolId: "school", employeeNo: "P1", fullName: "Math Teacher", fullNameAr: "أستاذ الرياضيات", position: "Teacher", hireDate: DAY, isTeacher: true, userId: teacherUser },
  })
  const csMath = await db.classSubject.create({ data: { classRoomId: classC, subjectId: math.id, teacherId: "emp-plan" } })
  otherTeacherUser = await signInAs("TEACHER")
  await db.employee.create({
    data: { id: "emp-other", schoolId: "school", employeeNo: "P2", fullName: "Art Teacher", position: "Teacher", hireDate: DAY, isTeacher: true, userId: otherTeacherUser },
  })
  await db.classSubject.create({ data: { classRoomId: classC, subjectId: art.id, teacherId: "emp-other" } })

  // The timetable slot for the Thursday Mathematics lesson and the course
  // lessons the draft builds on.
  await db.timetableSlot.create({ data: { classRoomId: classC, classSubjectId: csMath.id, dayOfWeek: 4, startTime: "08:00", endTime: "08:45", room: "B12" } })
  const course = await db.course.create({
    data: { id: "course-math", schoolId: "school", classRoomId: classC, subjectId: math.id, teacherId: "emp-plan", title: "Grade 1 Mathematics", titleAr: "رياضيات الصف الأول", status: "PUBLISHED" },
  })
  const [l1, l2] = await Promise.all([
    db.lesson.create({ data: { courseId: course.id, title: "Counting to ten", titleAr: "العد إلى عشرة", content: "…", orderIndex: 1 } }),
    db.lesson.create({ data: { courseId: course.id, title: "Shapes", titleAr: "الأشكال", content: "…", orderIndex: 2 } }),
  ])
  courseLessonTitles.push(l1.title, l2.title)

  adminUser = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("C8 — lesson plans", () => {
  it("the draft starts from the timetable and the class's course lessons", async () => {
    await signInAs("TEACHER", teacherUser)
    const url = `/api/v1/lesson-plans/draft?classRoomId=${classC}&subjectId=${mathId}&date=${DATE}`
    const r2 = await call(draftGET, url)
    expect(r2.status).toBe(200)
    const data = r2.data as { dayOfWeek: number; slots: { startTime: string; endTime: string; room: string | null }[]; courses: { lessons: { title: string }[] }[] }
    expect(data.dayOfWeek).toBe(4)
    expect(data.slots).toEqual([{ startTime: "08:00", endTime: "08:45", room: "B12" }])
    expect(data.courses).toHaveLength(1)
    expect(data.courses[0]!.lessons.map((l) => l.title)).toEqual(courseLessonTitles)
  })

  it("a teacher creates a plan for a lesson they teach — and cannot plan one they do not", async () => {
    await signInAs("TEACHER", teacherUser)
    const created = await createPlan({ classRoomId: classC, subjectId: mathId, date: DATE, goals: "أهداف الحصة", steps: "1. عدّ 2. اكتب", materials: "بطاقات", homework: "التمرين 3", notes: "ملاحظة" })
    expect(created.status).toBe(200)
    expect(created.data!.plan.date.slice(0, 10)).toBe(DATE)
    mathPlanId = created.data!.plan.id

    const wrong = await createPlan({ classRoomId: classC, subjectId: artId, date: DATE, goals: "x", steps: "y" })
    expect(wrong.status).toBe(403)
    expect(wrong.error?.code).toBe("NOT_TEACHING")

    // One plan per class-subject-day.
    const dup = await createPlan({ classRoomId: classC, subjectId: mathId, date: DATE, goals: "again", steps: "again" })
    expect(dup.status).toBe(409)
    // D4 — the answer says so in plain words, not the general duplicate error.
    expect(dup.error?.code).toBe("PLAN_EXISTS")
  })

  it("only the plan's teacher and portal admins may open it", async () => {
    await signInAs("TEACHER", teacherUser)
    expect((await call(oneGET, "/x", { params: { id: mathPlanId } })).status).toBe(200)

    await signInAs("TEACHER", otherTeacherUser)
    expect((await call(oneGET, "/x", { params: { id: mathPlanId } })).status).toBe(403)

    await signInAs("SCHOOL_ADMIN", adminUser)
    expect((await call(oneGET, "/x", { params: { id: mathPlanId } })).status).toBe(200)

    await signInAs("STUDENT")
    expect((await call(oneGET, "/x", { params: { id: mathPlanId } })).status).toBe(403)
    await signInAs("PARENT")
    expect((await call(oneGET, "/x", { params: { id: mathPlanId } })).status).toBe(403)
  })

  it("the teacher and a portal admin may edit it — another teacher may not", async () => {
    await signInAs("TEACHER", teacherUser)
    const own = await call(onePATCH, "/x", { method: "PATCH", body: { goals: "أهداف محدّثة" }, params: { id: mathPlanId } })
    expect(own.status).toBe(200)
    expect(own.data.plan.goals).toBe("أهداف محدّثة")

    await signInAs("TEACHER", otherTeacherUser)
    expect((await call(onePATCH, "/x", { method: "PATCH", body: { goals: "hijack" }, params: { id: mathPlanId } })).status).toBe(403)

    await signInAs("SCHOOL_ADMIN", adminUser)
    const adminEdit = await call(onePATCH, "/x", { method: "PATCH", body: { homework: "التمرين 4" }, params: { id: mathPlanId } })
    expect(adminEdit.status).toBe(200)
    // The owner never changes when an admin edits.
    expect(await db.lessonPlan.findUnique({ where: { id: mathPlanId }, select: { teacherId: true } })).toMatchObject({ teacherId: "emp-plan" })
  })

  it("only teachers author plans; the list separates owners", async () => {
    await signInAs("SCHOOL_ADMIN", adminUser)
    expect((await createPlan({ classRoomId: classC, subjectId: artId, date: DATE2, goals: "خطة الإدارة", steps: "خطوات" })).status).toBe(403)

    // The Art teacher authors the plan the admin will later manage.
    await signInAs("TEACHER", otherTeacherUser)
    const created = await createPlan({ classRoomId: classC, subjectId: artId, date: DATE2, goals: "خطة الأستاذ الآخر", steps: "خطوات" })
    expect(created.status).toBe(200)
    artPlanId = created.data!.plan.id

    await signInAs("TEACHER", teacherUser)
    const list = await call(listGET, "/x")
    expect(list.status).toBe(200)
    const plans = list.data.plans as { id: string }[]
    // The teacher sees only their own plans — the admin's Art plan is not theirs.
    expect(plans.some((p: { id: string }) => p.id === artPlanId)).toBe(false)
    expect(plans.some((p: { id: string }) => p.id === mathPlanId)).toBe(true)

    await signInAs("SCHOOL_ADMIN", adminUser)
    const adminList = await call(listGET, "/x")
    const all = adminList.data.plans as { id: string }[]
    expect(all.some((p: { id: string }) => p.id === artPlanId)).toBe(true)
    expect(all.some((p: { id: string }) => p.id === mathPlanId)).toBe(true)
  })

  it("deletion follows the same rule: the owner teacher or a portal admin", async () => {
    await signInAs("TEACHER", teacherUser)
    expect((await call(oneDELETE, "/x", { method: "DELETE", params: { id: artPlanId } })).status).toBe(403)

    await signInAs("SCHOOL_ADMIN", adminUser)
    expect((await call(oneDELETE, "/x", { method: "DELETE", params: { id: artPlanId } })).status).toBe(200)
    expect(await db.lessonPlan.findUnique({ where: { id: artPlanId } })).toBeNull()
  })
})

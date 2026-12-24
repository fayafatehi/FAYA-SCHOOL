// Task 14 — analytics must count in the DATABASE, not by loading every
// record. This seeds a school with 3,000 students (30 classes × 100), 20
// school days of submitted sessions and one record per student per session
// (60,000 records), then times the analytics call. The measured time is
// reported in docs/TASK_TRACKER.md.

import { createTestDatabase, headersMock, removeTestDatabase } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { attendanceAnalytics } from "@/lib/attendance-analytics"

jest.setTimeout(300_000)

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { id: "school", name: "Big school", nameAr: "مدرسة كبيرة", code: "B" } })
  await db.academicYear.create({ data: { id: "year", schoolId: school.id, name: "2026-2027", nameAr: "2026-2027", startDate: new Date("2026-08-30"), endDate: new Date("2027-05-30"), isActive: true } })
  await db.gradeLevel.create({ data: { id: "g1", schoolId: school.id, level: 1, name: "Grade 1", nameAr: "الصف 1" } })

  const classIds: string[] = []
  for (let c = 0; c < 30; c++) {
    const cls = await db.classRoom.create({
      data: { schoolId: school.id, academicYearId: "year", gradeLevelId: "g1", name: `Grade 1 - ${String.fromCharCode(65 + (c % 26))}${c}`, nameAr: `الصف 1 - ${c}`, section: String(c) },
    })
    classIds.push(cls.id)
  }

  // 3,000 students: 100 per class.
  const students: string[] = []
  for (let c = 0; c < 30; c++) {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      schoolId: school.id,
      studentNo: `FAYA-STU-${String(c * 100 + i + 1).padStart(5, "0")}`,
      fullName: `Student ${c * 100 + i + 1}`,
      gender: i % 2 === 0 ? "MALE" : "FEMALE",
      dateOfBirth: new Date("2012-01-01"),
      currentClassRoomId: classIds[c],
    }))
    await db.student.createMany({ data: rows })
    const ids = await db.student.findMany({ where: { currentClassRoomId: classIds[c] }, select: { id: true } })
    students.push(...ids.map((s) => s.id))
  }
  expect(students.length).toBe(3000)

  // 20 school days (Sundays..Thursdays of December 2026), one SUBMITTED
  // session per class per day, one record per student per session.
  const sessionIds: string[] = []
  const days: string[] = []
  for (let d = 1; d <= 28 && days.length < 20; d++) {
    const date = new Date(Date.UTC(2026, 11, d))
    const dow = date.getUTCDay()
    if (dow === 5 || dow === 6) continue
    days.push(date.toISOString())
  }
  for (const classRoomId of classIds) {
    for (const day of days) {
      const s = await db.attendanceSession.create({ data: { schoolId: school.id, classRoomId, date: new Date(day), status: "SUBMITTED" } })
      sessionIds.push(s.id)
    }
  }
  const statuses = ["PRESENT", "PRESENT", "PRESENT", "PRESENT", "LATE", "ABSENT", "EXCUSED"]
  for (let i = 0; i < sessionIds.length; i += 100) {
    const chunk = sessionIds.slice(i, i + 100)
    const classIndex = Math.floor(i / 20)
    const classStudents = students.slice(classIndex * 100, classIndex * 100 + 100)
    const records = chunk.flatMap((sessionId) =>
      classStudents.map((studentId, idx) => ({ sessionId, studentId, status: statuses[(idx + i) % statuses.length] }))
    )
    await db.attendanceRecord.createMany({ data: records })
  }
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("3,000 students × 20 days: the analytics answer comes from the database, fast", async () => {
  const total = await db.attendanceRecord.count()
  expect(total).toBe(60_000)

  const started = Date.now()
  const data = await attendanceAnalytics({ from: "2026-12-01", to: "2026-12-28" }, null)
  const elapsedAll = Date.now() - started
  // Every record counted, nothing loaded row by row into the application.
  expect(data.current.counts.records).toBe(60_000)
  expect(data.classes).toHaveLength(30)

  const startedScoped = Date.now()
  const scoped = await attendanceAnalytics({ from: "2026-12-01", to: "2026-12-28" }, [await db.classRoom.findFirstOrThrow({ where: { name: { startsWith: "Grade 1 - A" } } }).then((c) => c.id)])
  const elapsedScoped = Date.now() - startedScoped
  expect(scoped.current.counts.records).toBe(2_000)
  expect(scoped.classes).toHaveLength(1)

  // Report the real times (also printed for docs/TASK_TRACKER.md).
  // eslint-disable-next-line no-console
  console.log(`[perf] 3,000 students: full school ${elapsedAll}ms, one class ${elapsedScoped}ms`)
  expect(elapsedAll).toBeLessThan(15_000)
  expect(elapsedScoped).toBeLessThan(15_000)
})

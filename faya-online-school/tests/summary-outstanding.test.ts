/**
 * M6: the home screen's outstandingBalance (portal/summary) must match the
 * parent app's Fees screen total, which leaves CANCELLED and DRAFT invoices
 * out. Fails on the old code for DRAFT: the summary counted every invoice
 * that was not PAID or CANCELLED, so a DRAFT invoice appeared in the home
 * screen balance while the Fees screen excluded it.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { GET as summaryGET } from "@/app/api/v1/portal/summary/route"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
const FUTURE = new Date(Date.now() + 30 * 86_400_000)

let parentUserId: string

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Fees school", nameAr: "مدرسة", code: "FE" } })
  const year = await db.academicYear.create({ data: { schoolId: school.id, name: "Y", nameAr: "Y", startDate: DAY, endDate: FUTURE, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId: school.id, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "3C", nameAr: "3ج" } })
  await signInAs("STUDENT")
  const student = await db.student.create({
    data: { schoolId: school.id, userId: (await db.user.findFirst({ where: { fullName: "STUDENT" } }))?.id, studentNo: "NO-FE", fullName: "Fees Student", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id },
  })
  parentUserId = await signInAs("PARENT")
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "Fees Parent", phone: "+967700000003" } })
  await db.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } })

  // Invoices: only ISSUED 500 counts; CANCELLED 300 and DRAFT 200 must not.
  await db.invoice.createMany({
    data: [
      { schoolId: school.id, studentId: student.id, invoiceNo: "INV-FE-1", issueDate: DAY, dueDate: FUTURE, total: 500, paid: 0, status: "ISSUED" },
      { schoolId: school.id, studentId: student.id, invoiceNo: "INV-FE-2", issueDate: DAY, dueDate: FUTURE, total: 300, paid: 0, status: "CANCELLED" },
      { schoolId: school.id, studentId: student.id, invoiceNo: "INV-FE-3", issueDate: DAY, dueDate: FUTURE, total: 200, paid: 0, status: "DRAFT" },
    ],
  })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("outstandingBalance counts only ISSUED/PARTIALLY_PAID/OVERDUE (no CANCELLED, no DRAFT)", async () => {
  await signInAs("PARENT", parentUserId)
  const req = new Request(new URL("/api/v1/portal/summary?as=parent", "http://localhost:3000"))
  const res = await summaryGET(req)
  const text = await res.text()
  expect(res.status).toBe(200)
  const body = JSON.parse(text).data as { children?: Array<{ outstandingBalance: number }> }
  expect(body.children?.length).toBeGreaterThan(0)
  expect(body.children?.[0]?.outstandingBalance).toBe(500)
})

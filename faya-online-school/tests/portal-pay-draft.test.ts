import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)
jest.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirected to ${to}`)
  },
}))

// N3e: the Pay screen (src/app/portal/pay/page.tsx) must stop offering DRAFT
// invoices to parents, the same way the parent's total already leaves DRAFT
// and CANCELLED out (M6). The page hands its rows to PortalPayClient as
// props — the mock keeps the real client component out of the node test, and
// the assertions read `props.invoices` from the returned element.
jest.mock("@/components/app/portal-pay-client", () => ({
  PortalPayClient: () => null,
}))

import { db } from "@/lib/prisma"
import PortalPayPage from "@/app/portal/pay/page"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let parentUserId: string

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Pay school", nameAr: "Pay school", code: "P" } })
  const year = await db.academicYear.create({ data: { schoolId: school.id, name: "Y", nameAr: "Y", startDate: DAY, endDate: new Date("2027-12-01T00:00:00"), isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId: school.id, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })

  parentUserId = await signInAs("PARENT")
  const studentUserId = await signInAs("STUDENT")
  const student = await db.student.create({
    data: { schoolId: school.id, userId: studentUserId, studentNo: "NO-P", fullName: "Pay Child", fullNameAr: "Pay Child", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id },
  })
  await db.enrollment.create({ data: { studentId: student.id, classRoomId: room.id, academicYearId: year.id } })
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "Pay Parent", phone: "+967-P", email: "pay@test.local" } })
  await db.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } })

  await db.invoice.create({ data: { schoolId: school.id, studentId: student.id, invoiceNo: "INV-OPEN", subtotal: 100, total: 100, paid: 40, status: "OPEN" } })
  await db.invoice.create({ data: { schoolId: school.id, studentId: student.id, invoiceNo: "INV-DRAFT", subtotal: 999, total: 999, paid: 0, status: "DRAFT" } })
  await db.invoice.create({ data: { schoolId: school.id, studentId: student.id, invoiceNo: "INV-PAID", subtotal: 50, total: 50, paid: 50, status: "PAID" } })
  await db.invoice.create({ data: { schoolId: school.id, studentId: student.id, invoiceNo: "INV-CANCELLED", subtotal: 70, total: 70, paid: 0, status: "CANCELLED" } })
})

afterAll(() => {
  removeTestDatabase()
})

describe("the Pay screen never offers DRAFT invoices (N3e)", () => {
  it("shows the OPEN invoice and leaves DRAFT, PAID and CANCELLED out", async () => {
    signInAs("PARENT", parentUserId)

    const element = (await PortalPayPage()) as unknown as {
      props: { invoices: { invoiceNo: string; status: string; remaining: number }[] }
    }
    expect(element.props).toBeDefined()
    const offered = element.props.invoices

    // The payable invoice is offered, with the correct remaining amount.
    expect(offered.map((r) => r.invoiceNo)).toContain("INV-OPEN")
    expect(offered.find((r) => r.invoiceNo === "INV-OPEN")?.remaining).toBe(60)

    // DRAFT (the fault), PAID and CANCELLED are never offered.
    expect(offered.map((r) => r.status)).not.toContain("DRAFT")
    expect(offered.map((r) => r.invoiceNo)).not.toContain("INV-DRAFT")
    expect(offered.map((r) => r.invoiceNo)).not.toContain("INV-PAID")
    expect(offered.map((r) => r.invoiceNo)).not.toContain("INV-CANCELLED")
  })
})

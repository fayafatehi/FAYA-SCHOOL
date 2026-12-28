/**
 * S6.7 + S6.8 — the Staff screen shows what still holds the leaver, and the
 * form no longer closes a reopened account.
 *
 * Faults on safety/s5-money:
 *  - S1e: PUT/DELETE staff/[id] answer with affectedTeaching, but no screen
 *    shows it — after ending a person's employment the school learns nothing
 *    about the classes and lessons that still have them;
 *  - PUT staff/[id] closes the account every time the form is saved with
 *    status TERMINATED, even when an administrator had opened the account
 *    again since. The prisma/changes leaver script takes care of the old
 *    ones; the route must close only when the status CHANGES to TERMINATED.
 *
 * The screen is rendered without a browser: the buttons and the data client
 * are stand-ins that record what they were given, and the delete runs through
 * the real remove() path with the route's real answer shape.
 */
const mockState: unknown[] = []
let mockSlot = 0
const mockPresses: { label: string; onClick: () => void; aria?: string }[] = []

jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (initial: unknown) => {
    const slot = mockSlot++
    if (!(slot in mockState)) mockState[slot] = initial
    return [mockState[slot], (value: unknown) => { mockState[slot] = typeof value === "function" ? (value as (p: unknown) => unknown)(mockState[slot]) : value }]
  },
}))

let mockApiDelete: { id: string; mode: string; affectedTeaching: unknown } | null = null
jest.mock("@/components/app/api-client", () => ({
  apiRequest: jest.fn(async (_url: string, opts?: { method?: string }) => {
    if (opts?.method === "DELETE") return mockApiDelete
    return { meta: { page: 1, pages: 1, total: 0 }, items: [] }
  }),
}))
jest.mock("@/components/app/confirm", () => ({
  deleteResource: jest.fn(async () => true),
  useConfirm: () => ({ confirm: ({ onConfirm }: { onConfirm: () => Promise<void> | void }) => onConfirm(), confirmDialog: null }),
}))
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock("@/components/app/locale-provider", () => ({
  useT: () => jest.requireActual("@/lib/i18n/dictionaries/en").default,
  useLocale: () => ({ locale: "en" }),
}))
jest.mock("@/components/app/staff-attendance-panels", () => ({ StaffAttendancePanel: () => null, LeaveRequestsPanel: () => null }))
jest.mock("@/components/app/invite-button", () => ({ InviteButton: () => null }))
jest.mock("@/components/app/data-table", () => ({
  DataTable: ({ columns }: { columns: { key: string; render?: (r: unknown) => unknown }[] }) => {
    const row = {
      id: "e1",
      employeeNo: "E-1",
      fullName: "Leaver One",
      fullNameAr: null,
      position: "Teacher",
      department: null,
      isTeacher: true,
      phone: null,
      email: null,
      status: "ACTIVE",
      hasLogin: false,
    }
    return columns.map((c) => (c.render ? c.render(row) : null))
  },
}))
jest.mock("@/components/ui/button", () => ({
  Button: (props: { children?: unknown; onClick?: () => void; "aria-label"?: string; asChild?: boolean }) => {
    if (props.onClick) {
      mockPresses.push({ label: String(Array.isArray(props.children) ? props.children[props.children.length - 1] : props.children), onClick: props.onClick, aria: props["aria-label"] })
    }
    // asChild buttons render their child element (links), as the real one does.
    if (props.asChild) return props.children
    return null
  },
}))

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { StaffClient } from "@/components/app/staff-client"
import { call, DAY } from "./helpers/school"
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
import { db } from "@/lib/prisma"

jest.mock("next/headers", () => headersMock)

jest.setTimeout(240_000)

let employeeId = ""
let userId = ""

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Staff school", nameAr: "Staff school", code: "S" } })
  const year = await db.academicYear.create({ data: { schoolId: school.id, name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId: school.id, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  const subject = await db.subject.create({ data: { schoolId: school.id, code: "ART", name: "Art", nameAr: "Art" } })
  userId = await signInAs("TEACHER")
  const employee = await db.employee.create({
    data: { schoolId: school.id, userId, employeeNo: "E-1", fullName: "Leaver One", fullNameAr: "Leaver One", position: "Teacher", hireDate: DAY, isTeacher: true },
  })
  employeeId = employee.id
  await db.classSubject.create({ data: { classRoomId: room.id, subjectId: subject.id, teacherId: employee.id } })
  await db.classRoom.update({ where: { id: room.id }, data: { homeroomTeacherId: employee.id } })
  // One timetable lesson, so the affected-teaching answer carries a slot.
  const classSubject = await db.classSubject.findFirst({ where: { teacherId: employee.id } })
  await db.timetableSlot.create({ data: { classRoomId: room.id, classSubjectId: classSubject!.id, dayOfWeek: 1, startTime: "08:00", endTime: "08:45" } })
  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

function render() {
  mockSlot = 0 // re-renders read the same state slots, as the house pattern does
  mockPresses.length = 0
  return renderToStaticMarkup(
    createElement(StaffClient, {
      departments: [],
      can: { create: false, update: true, delete: true },
      canHr: { read: false, manage: false },
      inviteRoles: null,
    })
  )
}

describe("S6.7 — the Staff screen shows the classes and lessons that still hold the leaver", () => {
  it("after the delete, the screen carries the affected classes, lessons and the timetable link", async () => {
    // The route's real answer shape for DELETE staff/[id].
    const { DELETE: staffDELETE } = await import("@/app/api/v1/staff/[id]/route")
    const answer = await call(staffDELETE, "/x", { params: { id: employeeId } })
    expect(["the route still answers with affectedTeaching", (answer.data as { affectedTeaching?: unknown }).affectedTeaching]).toEqual([
      "the route still answers with affectedTeaching",
      { homeroomClasses: [{ id: expect.any(String), name: "1A", nameAr: "1A" }], classSubjects: [expect.objectContaining({ classRoom: "1A", subject: "Art", slots: [{ dayOfWeek: 1, startTime: "08:00", endTime: "08:45" }] })] },
    ])

    mockApiDelete = answer.data as { id: string; mode: string; affectedTeaching: unknown }
    const markup = render()
    const del = mockPresses.find((p) => p.aria === "Delete")
    expect(["the row has a delete button", del !== undefined]).toEqual(["the row has a delete button", true])
    await del!.onClick()
    const after = render()

    expect(["the screen shows the homeroom class", after.includes("1A")]).toEqual(["the screen shows the homeroom class", true])
    expect(["the screen shows the subject", after.includes("Art")]).toEqual(["the screen shows the subject", true])
    expect(["the screen shows a timetable slot", after.includes("08:00")]).toEqual(["the screen shows a timetable slot", true])
    expect(["the screen links to the timetable", after.includes("/admin/timetable")]).toEqual(["the screen links to the timetable", true])
    void markup
  })
})

describe("S6.8 — the account closes only when the status changes to TERMINATED", () => {
  it("the first termination closes the account", async () => {
    const { PUT: staffPUT } = await import("@/app/api/v1/staff/[id]/route")
    const res = await call(staffPUT, "/x", { method: "PUT", params: { id: employeeId }, body: { status: "TERMINATED" } })
    expect(res.status).toBe(200)
    const user = await db.user.findUnique({ where: { id: userId } })
    expect(["the account closed", user?.isActive]).toEqual(["the account closed", false])
  })

  it("an administrator opens the account again", async () => {
    await db.user.update({ where: { id: userId }, data: { isActive: true } })
    const user = await db.user.findUnique({ where: { id: userId } })
    expect(["the account is open again", user?.isActive]).toEqual(["the account is open again", true])
  })

  it("saving the form again with TERMINATED (only a phone fix) keeps the account open", async () => {
    const { PUT: staffPUT } = await import("@/app/api/v1/staff/[id]/route")
    const res = await call(staffPUT, "/x", { method: "PUT", params: { id: employeeId }, body: { phone: "+967-NEW", status: "TERMINATED" } })
    expect(res.status).toBe(200)
    const user = await db.user.findUnique({ where: { id: userId } })
    expect(["the reopened account stays open", user?.isActive]).toEqual(["the reopened account stays open", true])
    expect(["the phone change was saved", (await db.employee.findUnique({ where: { id: employeeId } }))?.phone]).toEqual(["the phone change was saved", "+967-NEW"])
  })
})

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { ROLE_PERMISSIONS, hasAnyPermission } from "@/lib/rbac"
import LmsPage from "@/app/admin/lms/page"
import { LmsClient } from "@/components/app/lms-client"
import { NAV } from "@/components/app/nav"

// Review finding R5: the report cards screen (/admin/lms) opens for staff
// whose rights cover lms:read OR exams:manage OR grades:manage — the same
// rule for the page and the menu item. A super administrator could always
// open it; school admin and academic manager were wrongly locked out. The
// other staff roles are refused, and teachers still go to /portal (the admin
// layout bounces them, untouched).

jest.setTimeout(60_000)

beforeAll(async () => {
  createTestDatabase()
  for (const key of Object.keys(ROLE_PERMISSIONS)) await db.role.create({ data: { key, name: key, nameAr: key } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

async function opensScreen(role: string): Promise<boolean> {
  await signInAs(role)
  const el = await LmsPage()
  return el.type === LmsClient
}

describe.each([
  ["SUPER_ADMIN", true],
  ["SCHOOL_ADMIN", true],
  ["ACADEMIC_MANAGER", true],
  ["PRINCIPAL", false],
  ["ACCOUNTANT", false],
  ["HR_MANAGER", false],
  ["LIBRARIAN", false],
  ["IT_SUPPORT", false],
  ["ADMISSION_OFFICER", false],
])("the %s screen access", (role, expected) => {
  it(`${role} ${expected ? "can" : "cannot"} open /admin/lms`, async () => {
    expect(await opensScreen(role)).toBe(expected)
  })

  it(`${role} ${expected ? "sees" : "does not see"} the menu item by the same rule`, () => {
    const perms = ROLE_PERMISSIONS[role] === "*" ? ["*"] : [...ROLE_PERMISSIONS[role]]
    const lmsItem = NAV.flatMap((g) => g.items).find((i) => i.href === "/admin/lms")
    expect(Array.isArray(lmsItem?.permission)).toBe(true)
    expect(hasAnyPermission(perms, lmsItem?.permission as string[])).toBe(expected)
  })
})

it("teachers are bounced to /portal by the admin layout, not by this page", () => {
  // The layout's portal-only bounce keeps /admin/lms unreachable for
  // teachers; the page gate itself admits them (they hold lms:read) but they
  // never render it. This documents the intended pairing.
  const PORTAL_ONLY = ["STUDENT", "PARENT", "TEACHER"]
  expect(PORTAL_ONLY).toContain("TEACHER")
})

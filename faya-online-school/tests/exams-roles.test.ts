// Exam viewer classification (P9-01): role -> viewer kind used by the
// portal fallback in the examination engine.
jest.mock("next/headers", () => ({
  cookies: jest.fn(() => ({ get: jest.fn(() => undefined) })),
}))
jest.mock("@/lib/prisma", () => ({ db: {} }))

import { viewerKind, EXAM_ADMIN_ROLES } from "@/lib/exams"

describe("exam viewerKind", () => {
  it("maps admin-family roles to ADMIN", () => {
    for (const role of EXAM_ADMIN_ROLES) {
      expect(viewerKind([role])).toBe("ADMIN")
    }
    expect(viewerKind(["SUPER_ADMIN", "TEACHER"])).toBe("ADMIN") // highest wins
  })

  it("maps teacher/student/parent viewers", () => {
    expect(viewerKind(["TEACHER"])).toBe("TEACHER")
    expect(viewerKind(["STUDENT"])).toBe("STUDENT")
    expect(viewerKind(["PARENT"])).toBe("PARENT")
    expect(viewerKind(["TEACHER", "PARENT"])).toBe("TEACHER")
  })

  it("returns OTHER for unknown roles and empty sets", () => {
    expect(viewerKind([])).toBe("OTHER")
    expect(viewerKind(["LIBRARIAN"])).toBe("OTHER")
  })

  it("keeps the documented admin role set", () => {
    // U5: the exam officer manages exams too; the vice principal is the
    // principal's deputy in the same set.
    expect([...EXAM_ADMIN_ROLES].sort()).toEqual(["ACADEMIC_MANAGER", "EXAM_OFFICER", "PRINCIPAL", "SCHOOL_ADMIN", "SUPER_ADMIN", "VICE_PRINCIPAL"])
  })
})

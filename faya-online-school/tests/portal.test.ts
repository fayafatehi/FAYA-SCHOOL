import {
  canMessage,
  isChildOfParent,
  isLateSubmission,
  isGradeType,
  isPermissionRequestType,
  allowedAppointmentTransitions,
  GRADE_TYPES,
  PERMISSION_REQUEST_TYPES,
  type ChildScope,
} from "@/lib/portal"

const children: ChildScope[] = [
  { studentId: "s1", fullName: "Omar", fullNameAr: "عمر", studentNo: "FAYA-STU-1", classRoomId: "c1", className: "G4-A", classNameAr: "ر4-أ" },
  { studentId: "s2", fullName: "Lina", fullNameAr: "لينا", studentNo: "FAYA-STU-2", classRoomId: null, className: null, classNameAr: null },
]

describe("parent-child scoping", () => {
  it("accepts linked children", () => {
    expect(isChildOfParent(children, "s1")).toBe(true)
    expect(isChildOfParent(children, "s2")).toBe(true)
  })

  it("rejects unrelated students", () => {
    expect(isChildOfParent(children, "s3")).toBe(false)
    expect(isChildOfParent([], "s1")).toBe(false)
  })

  it("accepts raw id lists", () => {
    expect(isChildOfParent(["s9"], "s9")).toBe(true)
  })
})

describe("message policy", () => {
  const base = {
    teacherClassRoomIds: ["c1"],
    studentClassRoomIds: ["c1"],
  }

  it("allows teacher ↔ parent of a student in their class", () => {
    expect(canMessage({ ...base, senderRoles: ["TEACHER"], recipientRoles: ["PARENT"] })).toBe(true)
    expect(canMessage({ ...base, senderRoles: ["PARENT"], recipientRoles: ["TEACHER"] })).toBe(true)
  })

  it("allows teacher ↔ student of their class", () => {
    expect(canMessage({ ...base, senderRoles: ["STUDENT"], recipientRoles: ["TEACHER"] })).toBe(true)
    expect(canMessage({ ...base, senderRoles: ["TEACHER"], recipientRoles: ["STUDENT"] })).toBe(true)
  })

  it("blocks teacher-student pairs outside the teacher's classes", () => {
    expect(canMessage({ ...base, studentClassRoomIds: ["c2"], senderRoles: ["STUDENT"], recipientRoles: ["TEACHER"] })).toBe(false)
  })

  it("blocks parent ↔ parent, student ↔ student and student ↔ parent", () => {
    expect(canMessage({ ...base, senderRoles: ["PARENT"], recipientRoles: ["PARENT"] })).toBe(false)
    expect(canMessage({ ...base, senderRoles: ["STUDENT"], recipientRoles: ["STUDENT"] })).toBe(false)
    expect(canMessage({ ...base, senderRoles: ["STUDENT"], recipientRoles: ["PARENT"] })).toBe(false)
    expect(canMessage({ ...base, senderRoles: ["PARENT"], recipientRoles: ["STUDENT"] })).toBe(false)
  })

  it("blocks teacher ↔ teacher (Phase 5 scope)", () => {
    expect(canMessage({ ...base, senderRoles: ["TEACHER"], recipientRoles: ["TEACHER"] })).toBe(false)
  })

  it("admins bypass the pair policy", () => {
    expect(
      canMessage({ ...base, studentClassRoomIds: ["c9"], senderRoles: ["SCHOOL_ADMIN"], recipientRoles: ["PARENT"] })
    ).toBe(true)
    expect(
      canMessage({ ...base, studentClassRoomIds: ["c9"], senderRoles: ["STUDENT"], recipientRoles: ["SCHOOL_ADMIN"] })
    ).toBe(true)
  })
})

describe("late submissions", () => {
  const due = new Date("2026-12-01T23:59:59")
  it("flags submissions after the deadline", () => {
    expect(isLateSubmission(due, new Date("2026-12-02T08:00:00"))).toBe(true)
  })
  it("accepts on-time submissions", () => {
    expect(isLateSubmission(due, new Date("2026-12-01T12:00:00"))).toBe(false)
  })
  it("never flags assignments without a deadline", () => {
    expect(isLateSubmission(null, new Date("2030-01-01"))).toBe(false)
  })
})

describe("enum guards", () => {
  it("validates grade types", () => {
    expect(isGradeType("QUIZ")).toBe(true)
    expect(isGradeType("FINAL")).toBe(false)
    expect(GRADE_TYPES).toContain("HOMEWORK")
  })
  it("validates permission request types", () => {
    expect(isPermissionRequestType("EARLY_PICKUP")).toBe(true)
    expect(isPermissionRequestType("SUSPENSION")).toBe(false)
    expect(PERMISSION_REQUEST_TYPES).toContain("LEAVE")
  })
})

describe("appointment transitions", () => {
  it("teacher decides pending requests", () => {
    expect(allowedAppointmentTransitions("PENDING", "TEACHER")).toEqual(["APPROVED", "DECLINED", "RESCHEDULED"])
  })
  it("parent responds to rescheduled proposals", () => {
    expect(allowedAppointmentTransitions("RESCHEDULED", "PARENT")).toEqual(["APPROVED", "DECLINED"])
  })
  it("parent cannot approve their own pending request", () => {
    expect(allowedAppointmentTransitions("PENDING", "PARENT")).toEqual([])
  })
  it("teacher can complete an approved appointment", () => {
    expect(allowedAppointmentTransitions("APPROVED", "TEACHER")).toEqual(["COMPLETED"])
  })
  it("admin has full power except staying put", () => {
    const t = allowedAppointmentTransitions("PENDING", "ADMIN")
    expect(t).toContain("APPROVED")
    expect(t).not.toContain("PENDING")
  })
})

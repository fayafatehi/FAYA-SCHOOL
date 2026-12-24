import {
  applyReviews,
  attendancePercentage,
  evaluatePromotions,
  planRetention,
  suggestMappings,
  type PromotionStudentInput,
} from "@/lib/promotion"

const student = (over: Partial<PromotionStudentInput> = {}): PromotionStudentInput => ({
  studentId: "st1",
  fullName: "Ahmed Ali",
  fullNameAr: "أحمد علي",
  status: "ACTIVE",
  currentClassRoomId: "classA1",
  attended: 90,
  excused: 5,
  totalRecords: 100,
  ...over,
})

const mappings = [{ fromClassId: "classA1", toClassId: "classA2" }]

describe("attendancePercentage", () => {
  it("excludes excused absences from the denominator", () => {
    // attended 90, total 100, excused 5 -> 90/95 = 94.7%
    expect(attendancePercentage(90, 100, 5)).toBe(94.7)
  })

  it("returns null when there are no effective records", () => {
    expect(attendancePercentage(0, 0)).toBeNull()
    expect(attendancePercentage(0, 10, 10)).toBeNull()
  })
})

describe("evaluatePromotions", () => {
  it("promotes active students with a mapping and sufficient attendance", () => {
    const [d] = evaluatePromotions([student()], { mappings, minAttendancePct: 75 })
    expect(d.decision).toBe("PROMOTE")
    expect(d.toClassId).toBe("classA2")
    expect(d.reason).toBeNull()
  })

  it("holds back students below the attendance threshold", () => {
    const [d] = evaluatePromotions([student({ attended: 50, totalRecords: 100 })], { mappings, minAttendancePct: 75 })
    expect(d.decision).toBe("HELD_BACK")
    expect(d.reason).toBe("ATTENDANCE_BELOW_75")
  })

  it("holds back students with no mapped target class", () => {
    const [d] = evaluatePromotions([student({ currentClassRoomId: "unknownClass" })], { mappings })
    expect(d.decision).toBe("HELD_BACK")
    expect(d.reason).toBe("NO_TARGET_CLASS")
  })

  it("skips non-active students with a reason", () => {
    const [d] = evaluatePromotions([student({ status: "WITHDRAWN" })], { mappings })
    expect(d.decision).toBe("SKIPPED")
    expect(d.reason).toBe("STATUS_WITHDRAWN")
  })

  it("skips students without a current class", () => {
    const [d] = evaluatePromotions([student({ currentClassRoomId: null })], { mappings })
    expect(d.decision).toBe("SKIPPED")
    expect(d.reason).toBe("NO_CLASS")
  })

  it("defaults the threshold to 75 when not provided", () => {
    const [d] = evaluatePromotions([student({ attended: 70, excused: 0, totalRecords: 100 })], { mappings })
    expect(d.decision).toBe("HELD_BACK")
    const [okD] = evaluatePromotions([student({ attended: 76, excused: 0, totalRecords: 100 })], { mappings })
    expect(okD.decision).toBe("PROMOTE")
  })
})

describe("suggestMappings", () => {
  const gradeLevels = [
    { id: "g1", level: 1 },
    { id: "g2", level: 2 },
    { id: "g3", level: 3 },
  ]

  it("maps each source class to the next grade level in the target year", () => {
    const source = [{ id: "a1", gradeLevelId: "g1" }]
    const pool = [
      { id: "a2", gradeLevelId: "g2" },
      { id: "b2", gradeLevelId: "g2" },
    ]
    expect(suggestMappings(source, gradeLevels, pool)).toEqual([{ fromClassId: "a1", toClassId: "a2" }])
  })

  it("returns no mapping when the next level has no class", () => {
    const source = [{ id: "a3", gradeLevelId: "g3" }]
    const pool = [{ id: "a2", gradeLevelId: "g2" }]
    expect(suggestMappings(source, gradeLevels, pool)).toEqual([])
  })
})

describe("planRetention", () => {
  const sourceClasses = [
    { id: "classA1", gradeLevelId: "g1" },
    { id: "classB1", gradeLevelId: "g1" },
  ]
  const targetClasses = [
    { id: "classA1b", gradeLevelId: "g1" },
    { id: "classA2", gradeLevelId: "g2" },
  ]

  it("places held-back students in a target-year class of the same grade level", () => {
    const [d] = evaluatePromotions([student({ attended: 50, totalRecords: 100 })], { mappings, minAttendancePct: 75 })
    expect(d.decision).toBe("HELD_BACK")
    const [planned] = planRetention([d], sourceClasses, targetClasses)
    expect(planned.decision).toBe("HELD_BACK")
    expect(planned.toClassId).toBe("classA1b")
    expect(planned.reason).toBe("ATTENDANCE_BELOW_75")
  })

  it("reports NO_RETENTION_CLASS when no same-grade target class exists", () => {
    const [d] = evaluatePromotions([student({ attended: 50, totalRecords: 100 })], { mappings, minAttendancePct: 75 })
    const [planned] = planRetention([d], sourceClasses, [{ id: "classA2", gradeLevelId: "g2" }])
    expect(planned.decision).toBe("HELD_BACK")
    expect(planned.toClassId).toBeNull()
    expect(planned.reason).toBe("NO_RETENTION_CLASS")
  })

  it("leaves promoted and skipped decisions untouched", () => {
    const decisions = evaluatePromotions(
      [student(), student({ status: "WITHDRAWN" })],
      { mappings, minAttendancePct: 75 }
    )
    const planned = planRetention(decisions, sourceClasses, targetClasses)
    expect(planned[0]).toEqual(decisions[0])
    expect(planned[1]).toEqual(decisions[1])
  })
})

describe("manual review", () => {
  const none = student({ attended: 0, excused: 0, totalRecords: 0 })

  it("sends a student with no attendance to judge by to manual review", () => {
    for (const s of [none, student({ attended: 0, excused: 4, totalRecords: 4 }), { ...none, currentClassRoomId: "unknownClass" }]) {
      const [d] = evaluatePromotions([s], { mappings, minAttendancePct: 0 })
      expect([d.decision, d.reason, d.toClassId]).toEqual(["MANUAL_REVIEW", "NO_ATTENDANCE", null])
    }
  })

  it("is not touched by the retention plan", () => {
    const [d] = evaluatePromotions([none], { mappings })
    expect(planRetention([d], [{ id: "classA1", gradeLevelId: "g1" }], [{ id: "classB1", gradeLevelId: "g1" }])).toEqual([d])
  })

  it("follows staff's choice, and only for students in review", () => {
    const decisions = evaluatePromotions([none, student({ studentId: "low", attended: 10 })], { mappings })
    const after = applyReviews(decisions, [{ studentId: "st1", decision: "PROMOTE" }, { studentId: "low", decision: "PROMOTE" }], mappings)
    expect(after.map((d) => [d.decision, d.toClassId, d.reason])).toEqual([
      ["PROMOTE", "classA2", "STAFF_DECISION"],
      ["HELD_BACK", "classA2", "ATTENDANCE_BELOW_75"],
    ])
    expect(applyReviews(decisions, [{ studentId: "st1", decision: "HELD_BACK" }], mappings)[0].decision).toBe("HELD_BACK")
    expect(applyReviews(decisions, [], mappings)).toEqual(decisions)
  })
})

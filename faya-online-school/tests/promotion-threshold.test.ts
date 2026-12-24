// Task 12 — the promotion threshold box. An attendance limit of 0 used to be
// treated as the default 75, because the dialog sent
// `Number(threshold) || undefined`. Now a filled box means itself (0 = 0) and
// an empty box means the default. These tests FAIL on the old behaviour.

import { DEFAULT_MIN_ATTENDANCE, evaluatePromotions, parseAttendanceThreshold } from "@/lib/promotion"

describe("parseAttendanceThreshold", () => {
  it("0 means 0, not the default", () => {
    expect(parseAttendanceThreshold("0")).toBe(0)
  })

  it("an empty box (or blanks) means the default", () => {
    expect(parseAttendanceThreshold("")).toBeUndefined()
    expect(parseAttendanceThreshold("   ")).toBeUndefined()
    expect(parseAttendanceThreshold(null)).toBeUndefined()
    expect(parseAttendanceThreshold(undefined)).toBeUndefined()
  })

  it("a filled box means itself", () => {
    expect(parseAttendanceThreshold("75")).toBe(75)
    expect(parseAttendanceThreshold("100")).toBe(100)
    expect(parseAttendanceThreshold(" 8 ")).toBe(8)
  })

  it("anything that is not a number in 0..100 means the default", () => {
    expect(parseAttendanceThreshold("abc")).toBeUndefined()
    expect(parseAttendanceThreshold("101")).toBeUndefined()
    expect(parseAttendanceThreshold("-1")).toBeUndefined()
    expect(parseAttendanceThreshold("NaN")).toBeUndefined()
  })
})

describe("evaluatePromotions with a 0 threshold", () => {
  const base = { studentId: "s1", fullName: "Student One", currentClassRoomId: "c1" }

  it("a student below 75% but at or above 0% is promoted when the limit is 0", () => {
    const decisions = evaluatePromotions([{ ...base, status: "ACTIVE", attended: 74, totalRecords: 100, excused: 0 }], {
      mappings: [{ fromClassId: "c1", toClassId: "c2" }],
      minAttendancePct: 0,
    })
    expect(decisions[0].decision).toBe("PROMOTE")
  })

  it("the same student is held back under the default limit", () => {
    const decisions = evaluatePromotions([{ ...base, status: "ACTIVE", attended: 74, totalRecords: 100, excused: 0 }], {
      mappings: [{ fromClassId: "c1", toClassId: "c2" }],
    })
    expect(decisions[0].decision).toBe("HELD_BACK")
    expect(decisions[0].reason).toBe(`ATTENDANCE_BELOW_${DEFAULT_MIN_ATTENDANCE}`)
  })
})

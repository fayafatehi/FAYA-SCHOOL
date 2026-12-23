import {
  assessStudent,
  RISK_THRESHOLDS,
  type StudentMetrics,
} from "@/lib/early-warning"

const base: StudentMetrics = {
  attendanceRate: 95,
  overdueCount: 0,
  missingRatio: null,
  overallGradeAvg: 80,
  recentGradeAvg: 80,
}

describe("FUT-06 early-warning scoring", () => {
  it("healthy student scores LOW with no signals", () => {
    const r = assessStudent(base)
    expect(r.level).toBe("LOW")
    expect(r.score).toBe(0)
    expect(r.signals).toEqual([])
  })

  it("null metrics (new student, no data) never fires signals", () => {
    const r = assessStudent({ attendanceRate: null, overdueCount: 0, missingRatio: null, overallGradeAvg: null, recentGradeAvg: null })
    expect(r.level).toBe("LOW")
    expect(r.score).toBe(0)
    expect(r.signals).toEqual([])
  })

  it("low attendance fires ATTENDANCE_LOW at threshold weight", () => {
    const r = assessStudent({ ...base, attendanceRate: 70 })
    expect(r.signals).toHaveLength(1)
    expect(r.signals[0]).toMatchObject({ code: "ATTENDANCE_LOW", value: 70, points: RISK_THRESHOLDS.attendancePoints })
    expect(r.score).toBe(RISK_THRESHOLDS.attendancePoints)
    expect(r.level).toBe("MEDIUM")
  })

  it("attendance exactly at the threshold does not fire", () => {
    const r = assessStudent({ ...base, attendanceRate: RISK_THRESHOLDS.attendanceRatePct })
    expect(r.signals).toEqual([])
    expect(r.level).toBe("LOW")
  })

  it("overdue assignments accumulate and cap at the maximum", () => {
    const r3 = assessStudent({ ...base, overdueCount: 3 })
    expect(r3.score).toBe(30)
    const r9 = assessStudent({ ...base, overdueCount: 9 })
    expect(r9.signals[0]).toMatchObject({ code: "OVERDUE_ASSIGNMENTS", value: 9, points: RISK_THRESHOLDS.overdueMaxPoints })
    expect(r9.score).toBe(RISK_THRESHOLDS.overdueMaxPoints)
    expect(r9.level).toBe("MEDIUM")
  })

  it("missing-submission ratio fires only strictly above the threshold", () => {
    const at = assessStudent({ ...base, overdueCount: 2, missingRatio: RISK_THRESHOLDS.missingRatioPct })
    expect(at.signals.map((s) => s.code)).not.toContain("MISSING_SUBMISSIONS")
    const above = assessStudent({ ...base, overdueCount: 2, missingRatio: 0.75 })
    expect(above.signals.map((s) => s.code)).toContain("MISSING_SUBMISSIONS")
    expect(above.score).toBe(20 + RISK_THRESHOLDS.missingPoints)
  })

  it("grade decline fires on a >10 point drop; small drops do not", () => {
    const small = assessStudent({ ...base, overallGradeAvg: 80, recentGradeAvg: 74 })
    expect(small.signals).toEqual([])
    const drop = assessStudent({ ...base, overallGradeAvg: 80, recentGradeAvg: 68 })
    expect(drop.signals[0]).toMatchObject({ code: "GRADE_DECLINE", value: 12, points: RISK_THRESHOLDS.gradeDeclinePoints })
    expect(drop.level).toBe("MEDIUM")
  })

  it("decline of exactly 10 does not fire (strictly above)", () => {
    const r = assessStudent({ ...base, overallGradeAvg: 80, recentGradeAvg: 70 })
    expect(r.signals).toEqual([])
  })

  it("low overall average fires LOW_GRADES", () => {
    const r = assessStudent({ ...base, overallGradeAvg: 55, recentGradeAvg: 55 })
    expect(r.signals[0]).toMatchObject({ code: "LOW_GRADES", value: 55, points: RISK_THRESHOLDS.lowGradePoints })
    expect(r.level).toBe("LOW") // 20 < mediumScore
  })

  it("cumulative risk crosses HIGH at the documented boundary", () => {
    // 35 (attendance) + 30 (overdue cap) = 65 → HIGH
    const r = assessStudent({ ...base, attendanceRate: 60, overdueCount: 5 })
    expect(r.score).toBe(65)
    expect(r.level).toBe("HIGH")
  })

  it("score 50 is HIGH and 49 is MEDIUM", () => {
    // 35 + 20 (low grades 55) = 55 → HIGH
    expect(assessStudent({ ...base, attendanceRate: 60, overallGradeAvg: 55, recentGradeAvg: 55 }).level).toBe("HIGH")
    // 35 + 15 (missing) = 50 → HIGH boundary
    expect(assessStudent({ ...base, attendanceRate: 60, overdueCount: 0, missingRatio: 0.8, overallGradeAvg: 80, recentGradeAvg: 80 }).level).toBe("HIGH")
    // 35 + 10 (1 overdue) = 45 → MEDIUM
    expect(assessStudent({ ...base, attendanceRate: 60, overdueCount: 1 }).level).toBe("MEDIUM")
    // 25 → MEDIUM boundary (missing 15 + one overdue 10)
    expect(assessStudent({ ...base, attendanceRate: 95, overdueCount: 1, missingRatio: 0.8, overallGradeAvg: 80, recentGradeAvg: 80 }).level).toBe("MEDIUM")
    // 10 → LOW (single overdue)
    expect(assessStudent({ ...base, attendanceRate: 95, overdueCount: 1 }).level).toBe("LOW")
  })

  it("worst-case student collects every signal with stable ordering", () => {
    const r = assessStudent({ attendanceRate: 40, overdueCount: 4, missingRatio: 1, overallGradeAvg: 45, recentGradeAvg: 30 })
    expect(r.signals.map((s) => s.code)).toEqual([
      "ATTENDANCE_LOW",
      "OVERDUE_ASSIGNMENTS",
      "MISSING_SUBMISSIONS",
      "GRADE_DECLINE",
      "LOW_GRADES",
    ])
    // 35 + 30 (capped) + 15 + 25 + 20 = 125
    expect(r.score).toBe(125)
    expect(r.level).toBe("HIGH")
  })
})

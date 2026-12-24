import { buildCoachActions } from "@/lib/study-coach"
import type { RiskSignal } from "@/lib/early-warning"

// FUT-04 batch 1: the rule engine is pure — same signals in, same plan out.
const sig = (code: string, value: number, threshold = 0, points = 0): RiskSignal =>
  ({ code, value, threshold, points }) as RiskSignal

describe("study coach rule engine (FUT-04 batch 1)", () => {
  it("maps ATTENDANCE_LOW with the percentage", () => {
    const [a] = buildCoachActions([sig("ATTENDANCE_LOW", 58.3)], { weakestSubjectsEn: [], weakestSubjectsAr: [] })
    expect(a.code).toBe("ATTENDANCE_LOW")
    expect(a.text).toContain("58.3%")
    expect(a.textAr).toContain("58.3%")
  })

  it("maps OVERDUE_ASSIGNMENTS with the count", () => {
    const [a] = buildCoachActions([sig("OVERDUE_ASSIGNMENTS", 4)], { weakestSubjectsEn: [], weakestSubjectsAr: [] })
    expect(a.text).toContain("4 past-due")
  })

  it("formats MISSING_SUBMISSIONS as a percentage", () => {
    const [a] = buildCoachActions([sig("MISSING_SUBMISSIONS", 0.5)], { weakestSubjectsEn: [], weakestSubjectsAr: [] })
    expect(a.text).toContain("50%")
  })

  it("maps GRADE_DECLINE with the dropped points", () => {
    const [a] = buildCoachActions([sig("GRADE_DECLINE", 14.5)], { weakestSubjectsEn: [], weakestSubjectsAr: [] })
    expect(a.text).toContain("14.5 points")
  })

  it("LOW_GRADES names the weakest subjects when available", () => {
    const [a] = buildCoachActions([sig("LOW_GRADES", 55)], {
      weakestSubjectsEn: ["Mathematics", "Physics"],
      weakestSubjectsAr: ["الرياضيات", "الفيزياء"],
    })
    expect(a.text).toContain("Mathematics and Physics")
    expect(a.textAr).toContain("الرياضيات و الفيزياء")
  })

  it("LOW_GRADES falls back to a generic review action without subject data", () => {
    const [a] = buildCoachActions([sig("LOW_GRADES", 55)], { weakestSubjectsEn: [], weakestSubjectsAr: [] })
    expect(a.text).toContain("weekly review")
  })

  it("keeps signal order — strongest signal gets the first step", () => {
    const actions = buildCoachActions(
      [sig("ATTENDANCE_LOW", 70), sig("OVERDUE_ASSIGNMENTS", 3), sig("GRADE_DECLINE", 12)],
      { weakestSubjectsEn: [], weakestSubjectsAr: [] }
    )
    expect(actions.map((a) => a.code)).toEqual(["ATTENDANCE_LOW", "OVERDUE_ASSIGNMENTS", "GRADE_DECLINE"])
  })

  it("returns no actions for a clean student", () => {
    expect(buildCoachActions([], { weakestSubjectsEn: [], weakestSubjectsAr: [] })).toEqual([])
  })

  it("every action carries both locales", () => {
    const actions = buildCoachActions(
      [sig("ATTENDANCE_LOW", 70), sig("MISSING_SUBMISSIONS", 0.4), sig("LOW_GRADES", 55)],
      { weakestSubjectsEn: [], weakestSubjectsAr: [] }
    )
    for (const a of actions) {
      expect(a.text.length).toBeGreaterThan(10)
      expect(a.textAr.length).toBeGreaterThan(10)
    }
  })
})

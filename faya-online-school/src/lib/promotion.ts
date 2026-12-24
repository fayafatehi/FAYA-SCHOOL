// Student promotion rule engine (pure functions; unit-tested in tests/promotion.test.ts).
//
// A student is promoted when:
//  - their status is ACTIVE,
//  - a target class mapping exists for their current class,
//  - their attendance percentage in the source year meets the configured threshold.
// Otherwise they are held back with a machine-readable reason. A student with
// no attendance to judge by is neither: they go to manual review, and nothing
// happens to them until staff decide.

export interface PromotionStudentInput {
  studentId: string
  fullName: string
  fullNameAr?: string | null
  status: string
  currentClassRoomId: string | null
  attended: number // present + late count
  excused: number
  totalRecords: number
}

export interface PromotionMapping {
  fromClassId: string
  toClassId: string
}

export interface PromotionDecision {
  studentId: string
  fullName: string
  fullNameAr?: string | null
  fromClassId: string | null
  toClassId: string | null
  attendancePct: number | null
  decision: "PROMOTE" | "HELD_BACK" | "SKIPPED" | "MANUAL_REVIEW"
  reason: string | null
}

export interface PromotionRuleOptions {
  mappings: PromotionMapping[]
  minAttendancePct?: number // 0-100; default 75
}

export const DEFAULT_MIN_ATTENDANCE = 75

/**
 * The staff's attendance-threshold box. A filled box means itself — 0 means
 * 0, not the default — and an empty box (or anything that is not a number in
 * 0..100) means "use the default". Task 12: `Number(value) || undefined`
 * treated 0 as empty.
 */
export function parseAttendanceThreshold(value: string | null | undefined): number | undefined {
  if (!value || !value.trim()) return undefined
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : undefined
}

export function attendancePercentage(attended: number, totalRecords: number, excused = 0): number | null {
  const effective = totalRecords - excused
  if (effective <= 0) return null
  return Math.round((attended / effective) * 1000) / 10
}

export function evaluatePromotions(students: PromotionStudentInput[], opts: PromotionRuleOptions): PromotionDecision[] {
  const minPct = opts.minAttendancePct ?? DEFAULT_MIN_ATTENDANCE
  const map = new Map(opts.mappings.map((m) => [m.fromClassId, m.toClassId]))

  return students.map((s) => {
    const base = {
      studentId: s.studentId,
      fullName: s.fullName,
      fullNameAr: s.fullNameAr ?? null,
      fromClassId: s.currentClassRoomId,
    }
    if (s.status !== "ACTIVE") {
      return { ...base, toClassId: null, attendancePct: null, decision: "SKIPPED" as const, reason: `STATUS_${s.status}` }
    }
    if (!s.currentClassRoomId) {
      return { ...base, toClassId: null, attendancePct: null, decision: "SKIPPED" as const, reason: "NO_CLASS" }
    }
    const pct = attendancePercentage(s.attended, s.totalRecords, s.excused)
    if (pct === null) {
      return { ...base, toClassId: null, attendancePct: null, decision: "MANUAL_REVIEW" as const, reason: "NO_ATTENDANCE" }
    }
    const toClassId = map.get(s.currentClassRoomId) ?? null
    if (!toClassId) {
      return { ...base, toClassId: null, attendancePct: null, decision: "HELD_BACK" as const, reason: "NO_TARGET_CLASS" }
    }
    if (pct < minPct) {
      return { ...base, toClassId, attendancePct: pct, decision: "HELD_BACK" as const, reason: `ATTENDANCE_BELOW_${minPct}` }
    }
    return { ...base, toClassId, attendancePct: pct, decision: "PROMOTE" as const, reason: null }
  })
}

/** What staff chose for one student who needs manual review. */
export interface PromotionReview {
  studentId: string
  decision: "PROMOTE" | "HELD_BACK"
}

/**
 * Applies the choices staff made. Only students in manual review are affected:
 * a choice for anyone else is ignored, because the attendance rule decides
 * there. A student without a choice stays in manual review.
 */
export function applyReviews(decisions: PromotionDecision[], reviews: PromotionReview[], mappings: PromotionMapping[]): PromotionDecision[] {
  const choice = new Map(reviews.map((r) => [r.studentId, r.decision]))
  const target = new Map(mappings.map((m) => [m.fromClassId, m.toClassId]))
  return decisions.map((d) => {
    const chosen = choice.get(d.studentId)
    if (d.decision !== "MANUAL_REVIEW" || !chosen) return d
    if (chosen === "HELD_BACK") return { ...d, decision: chosen, reason: "STAFF_DECISION" }
    const toClassId = d.fromClassId ? (target.get(d.fromClassId) ?? null) : null
    return toClassId ? { ...d, toClassId, decision: chosen, reason: "STAFF_DECISION" } : d
  })
}

/** Suggests target classes by matching the next grade level for each source class. */
export function suggestMappings(
  classes: { id: string; gradeLevelId: string }[],
  gradeLevels: { id: string; level: number }[],
  targetYearClassPool: { id: string; gradeLevelId: string }[]
): PromotionMapping[] {
  const levelById = new Map(gradeLevels.map((g) => [g.id, g.level]))
  const byLevel = new Map<number, string>()
  for (const cls of targetYearClassPool) {
    if (!byLevel.has(levelById.get(cls.gradeLevelId) ?? -1)) {
      byLevel.set(levelById.get(cls.gradeLevelId) ?? -1, cls.id)
    }
  }
  const mappings: PromotionMapping[] = []
  for (const cls of classes) {
    const currentLevel = levelById.get(cls.gradeLevelId) ?? -1
    const target = byLevel.get(currentLevel + 1)
    if (target) mappings.push({ fromClassId: cls.id, toClassId: target })
  }
  return mappings
}

export interface ClassGradeRef {
  id: string
  gradeLevelId: string
}

/**
 * Plans grade-retention placement for HELD_BACK decisions: a held-back student
 * repeats the same grade level, so they are placed in the target-year class
 * whose gradeLevelId matches their source class. When no such class exists,
 * toClassId becomes null and the decision reason is set to NO_RETENTION_CLASS.
 * Non HELD_BACK decisions are returned untouched.
 */
export function planRetention(
  decisions: PromotionDecision[],
  sourceClasses: ClassGradeRef[],
  targetClasses: ClassGradeRef[]
): PromotionDecision[] {
  const gradeLevelBySourceClass = new Map(sourceClasses.map((c) => [c.id, c.gradeLevelId]))
  const retentionClassByGrade = new Map<string, string>()
  for (const cls of targetClasses) {
    if (!retentionClassByGrade.has(cls.gradeLevelId)) {
      retentionClassByGrade.set(cls.gradeLevelId, cls.id)
    }
  }
  return decisions.map((d) => {
    if (d.decision !== "HELD_BACK") return d
    const gradeLevelId = d.fromClassId ? gradeLevelBySourceClass.get(d.fromClassId) : undefined
    const toClassId = gradeLevelId ? (retentionClassByGrade.get(gradeLevelId) ?? null) : null
    if (!toClassId) {
      return { ...d, toClassId: null, reason: "NO_RETENTION_CLASS" }
    }
    return { ...d, toClassId }
  })
}

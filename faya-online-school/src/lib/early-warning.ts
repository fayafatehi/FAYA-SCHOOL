// FUT-06 (Release 2 batch 1): intelligent performance analytics — early
// difficulty identification. Pure, deterministic risk scoring so the engine is
// unit-testable and explainable: every fired signal carries its metric value,
// the threshold that fired it, and its point contribution. UI translates the
// signal codes into the active locale; this module never reads the database.

export type RiskLevel = "HIGH" | "MEDIUM" | "LOW"

export type RiskSignalCode =
  | "ATTENDANCE_LOW"
  | "OVERDUE_ASSIGNMENTS"
  | "MISSING_SUBMISSIONS"
  | "GRADE_DECLINE"
  | "LOW_GRADES"

export interface RiskSignal {
  code: RiskSignalCode
  /** Observed metric value that fired the signal. */
  value: number
  /** Threshold the value crossed (documented in RISK_THRESHOLDS). */
  threshold: number
  /** Point contribution to the score. */
  points: number
}

export interface StudentMetrics {
  /** Attendance rate over the last 30 days, 0-100; null = no records yet. */
  attendanceRate: number | null
  /** Past-due assignments (90-day window) with no submission by the student. */
  overdueCount: number
  /**
   * Fraction of past-due assignments (90-day window) with no submission,
   * 0-1; null = nothing past due to measure.
   */
  missingRatio: number | null
  /** Average of the student's grade records, percent 0-100; null = none. */
  overallGradeAvg: number | null
  /** Average of the 5 most recent grade records, percent; null = fewer than 2. */
  recentGradeAvg: number | null
}

export interface RiskAssessment {
  score: number
  level: RiskLevel
  signals: RiskSignal[]
}

/**
 * Documented thresholds and weights. Kept in one exported object so tuning is
 * explicit, reviewable, and covered by the unit tests.
 */
export const RISK_THRESHOLDS = {
  /** Attendance below this rate (percent) fires ATTENDANCE_LOW. */
  attendanceRatePct: 85,
  attendancePoints: 35,
  /** Points per past-due unsubmitted assignment (OVERDUE_ASSIGNMENTS). */
  overduePerAssignmentPoints: 10,
  overdueMaxPoints: 30,
  /** Missing-submission ratio strictly above this fires MISSING_SUBMISSIONS. */
  missingRatioPct: 0.5,
  missingPoints: 15,
  /** Overall minus recent average strictly above this fires GRADE_DECLINE. */
  gradeDeclinePct: 10,
  gradeDeclinePoints: 25,
  /** Overall average strictly below this fires LOW_GRADES. */
  lowGradePct: 60,
  lowGradePoints: 20,
  /** Score at/above → HIGH; at/above mediumScore → MEDIUM; else LOW. */
  highScore: 50,
  mediumScore: 25,
} as const

const T = RISK_THRESHOLDS

/**
 * Score one student from pre-gathered metrics. Deterministic and side-effect
 * free; signals are returned in the fixed order of the rule list so dashboards
 * are stable across requests.
 */
export function assessStudent(m: StudentMetrics): RiskAssessment {
  const signals: RiskSignal[] = []
  let score = 0

  if (m.attendanceRate !== null && m.attendanceRate < T.attendanceRatePct) {
    signals.push({ code: "ATTENDANCE_LOW", value: m.attendanceRate, threshold: T.attendanceRatePct, points: T.attendancePoints })
    score += T.attendancePoints
  }

  if (m.overdueCount > 0) {
    const points = Math.min(m.overdueCount * T.overduePerAssignmentPoints, T.overdueMaxPoints)
    signals.push({ code: "OVERDUE_ASSIGNMENTS", value: m.overdueCount, threshold: 1, points })
    score += points
  }

  if (m.missingRatio !== null && m.missingRatio > T.missingRatioPct) {
    signals.push({ code: "MISSING_SUBMISSIONS", value: m.missingRatio, threshold: T.missingRatioPct, points: T.missingPoints })
    score += T.missingPoints
  }

  if (m.overallGradeAvg !== null && m.recentGradeAvg !== null && m.overallGradeAvg - m.recentGradeAvg > T.gradeDeclinePct) {
    signals.push({ code: "GRADE_DECLINE", value: Math.round((m.overallGradeAvg - m.recentGradeAvg) * 10) / 10, threshold: T.gradeDeclinePct, points: T.gradeDeclinePoints })
    score += T.gradeDeclinePoints
  }

  if (m.overallGradeAvg !== null && m.overallGradeAvg < T.lowGradePct) {
    signals.push({ code: "LOW_GRADES", value: m.overallGradeAvg, threshold: T.lowGradePct, points: T.lowGradePoints })
    score += T.lowGradePoints
  }

  const level: RiskLevel = score >= T.highScore ? "HIGH" : score >= T.mediumScore ? "MEDIUM" : "LOW"
  return { score, level, signals }
}

// FUT-04 batch 2 — teacher-facing coaching suggestions. The study coach (batch
// 1) tells a STUDENT what to do next; this tells the TEACHER which students in
// their classes need attention first, why (the FUT-06 signals), and what the
// study-coach rule engine would suggest for them. Same honest framing as the
// rest of the assistant endpoints: deterministic rules over existing data —
// no model calls, because the app holds no LLM credentials.
//
// Only non-LOW students are detailed (capped), but the full class is always
// evaluated so the count is honest; risk levels and scores stay staff-only,
// exactly like the admin early-warning panel.

import { computeEarlyWarningRows, type EarlyWarningStudentRef } from "@/lib/early-warning-server"
import { buildStudyCoachCards } from "@/lib/study-coach"
import type { RiskSignal } from "@/lib/early-warning"

export interface TeacherCoachingStudent {
  studentId: string
  studentNo: string
  fullName: string
  fullNameAr: string | null
  classRoom: { id: string; name: string; nameAr: string | null } | null
  level: "HIGH" | "MEDIUM" | "LOW"
  score: number
  signals: RiskSignal[]
  weakestSubjects: { name: string; nameAr: string; avgPct: number }[]
  topAction: { text: string; textAr: string } | null
}

export interface TeacherCoaching {
  generatedAt: string
  evaluated: number
  students: TeacherCoachingStudent[]
}

/**
 * Evaluate every student given (already scoped to the teacher's classes),
 * then detail the highest-risk ones with their weakest subjects and the
 * study-coach actions. Deterministic: computeEarlyWarningRows sorts by score,
 * so the detail cap keeps the worst first.
 *
 * C7 — allowedSubjectIdsByClass narrows what the VIEWER may coach per class:
 * the subjects they teach there, or every subject of a class they are the
 * homeroom teacher of. A missing entry means no subject at all (strict).
 */
export async function buildTeacherCoaching(
  students: EarlyWarningStudentRef[],
  limit = 10,
  opts?: { allowedSubjectIdsByClass?: Map<string, Set<string>> }
): Promise<TeacherCoaching> {
  const { rows } = await computeEarlyWarningRows(students)
  const focus = rows.filter((r) => r.level !== "LOW").slice(0, limit)
  if (focus.length === 0) {
    return { generatedAt: new Date().toISOString(), evaluated: rows.length, students: [] }
  }

  const allowedSubjectIdsByStudent = opts?.allowedSubjectIdsByClass
    ? new Map(
        focus.map((r) => {
          const allowed = opts.allowedSubjectIdsByClass?.get(r.classRoom?.id ?? "")
          return [r.studentId, allowed ? new Set(allowed) : new Set<string>()]
        })
      )
    : undefined

  const cards = await buildStudyCoachCards(
    focus.map((r) => ({ id: r.studentId, studentNo: r.studentNo, fullName: r.fullName, fullNameAr: r.fullNameAr, currentClass: r.classRoom })),
    allowedSubjectIdsByStudent ? { allowedSubjectIdsByStudent } : undefined
  )
  const cardByStudent = new Map(cards.map((c) => [c.studentId, c]))

  return {
    generatedAt: new Date().toISOString(),
    evaluated: rows.length,
    students: focus.map((r) => {
      const card = cardByStudent.get(r.studentId)
      return {
        studentId: r.studentId,
        studentNo: r.studentNo,
        fullName: r.fullName,
        fullNameAr: r.fullNameAr,
        classRoom: r.classRoom,
        level: r.level,
        score: r.score,
        signals: r.signals,
        weakestSubjects: card?.weakestSubjects ?? [],
        topAction: card?.actions[0] ? { text: card.actions[0].text, textAr: card.actions[0].textAr } : null,
      }
    }),
  }
}

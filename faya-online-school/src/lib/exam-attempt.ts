// Rules for sitting an exam that the attempt routes share.
import type { Exam } from "@prisma/client"
import { z } from "zod"

import { getParentChildren, getStudentScope } from "@/lib/portal"

const MINUTE = 60_000
/** Network grace after the time is over. */
export const GRACE_MS = 30_000
/** Students may open an exam this long before its start. */
export const EARLY_MS = 15 * MINUTE
/** How long a new exam stays open when staff choose no closing time. */
export const DEFAULT_OPEN_MS = 24 * 60 * MINUTE

export const answersSchema = z.record(z.string(), z.string().max(5000))

/** Attempt metadata stored alongside answers in ExamResult.answers JSON. */
export type AttemptMeta = {
  answers: Record<string, string>
  order?: string[]
  optionOrder?: Record<string, string[]>
}

export function loadMeta(raw: string | null): AttemptMeta {
  if (!raw) return { answers: {} }
  try {
    const parsed = JSON.parse(raw) as AttemptMeta
    if (parsed && typeof parsed === "object" && parsed.answers && typeof parsed.answers === "object") {
      return { answers: parsed.answers, order: parsed.order, optionOrder: parsed.optionOrder }
    }
    // Legacy shape: plain answer map.
    return { answers: parsed as unknown as Record<string, string> }
  } catch {
    return { answers: {} }
  }
}

/** Adds the answers that belong to this exam; returns how many were taken. */
export function mergeAnswers(meta: AttemptMeta, answers: Record<string, string>, questionIds: Iterable<string>): number {
  const valid = new Set(questionIds)
  let taken = 0
  for (const [id, value] of Object.entries(answers)) {
    if (!valid.has(id)) continue
    meta.answers[id] = value
    taken++
  }
  return taken
}

/** When an attempt ends: its own duration or the exam's closing time, whichever is first. */
export function attemptDeadline(startedAt: Date | null, exam: Pick<Exam, "durationMin" | "closesAt">): Date {
  const own = (startedAt?.getTime() ?? Date.now()) + exam.durationMin * MINUTE
  return new Date(exam.closesAt ? Math.min(own, exam.closesAt.getTime()) : own)
}

export type StartProblem = { code: string; message: string; status: number; details?: unknown }

/** Reason a student may not start this exam now, or null. */
export function startProblem(
  exam: Pick<Exam, "status" | "examDate" | "closesAt" | "maxAttempts" | "classRoomId">,
  student: { classRoomId: string | null; attemptsUsed: number },
  now = Date.now()
): StartProblem | null {
  if (exam.classRoomId !== student.classRoomId) {
    return { code: "FORBIDDEN", message: "This exam is for another class", status: 403 }
  }
  if (exam.status !== "PUBLISHED") return { code: "EXAM_NOT_OPEN", message: "Exam is not open for delivery", status: 409 }
  if (now < exam.examDate.getTime() - EARLY_MS) {
    return { code: "EXAM_NOT_OPEN", message: "Exam is not open yet", status: 409, details: { opensAt: exam.examDate } }
  }
  if (exam.closesAt && now >= exam.closesAt.getTime()) {
    return { code: "EXAM_CLOSED", message: "This exam has closed", status: 409, details: { closedAt: exam.closesAt } }
  }
  if (student.attemptsUsed >= exam.maxAttempts) {
    return { code: "NO_ATTEMPTS_LEFT", message: "You have used all your attempts for this exam", status: 409, details: { maxAttempts: exam.maxAttempts } }
  }
  return null
}

/** Students of this user who are in the class, for the student or parent view. */
export async function studentsInClass(user: { sub: string; roles: string[] }, classRoomId: string): Promise<string[]> {
  if (user.roles.includes("STUDENT")) {
    const scope = await getStudentScope(user.sub)
    return scope?.classRoomId === classRoomId ? [scope.studentId] : []
  }
  const children = await getParentChildren(user.sub)
  return children.filter((c) => c.classRoomId === classRoomId).map((c) => c.studentId)
}

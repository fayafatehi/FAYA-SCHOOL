"use client"

/**
 * Shared types + helpers for the teacher portal subcomponents.
 * Everything here is client-side only; no server imports.
 */

import type { Locale } from "@/components/app/locale-provider"
import { loadJson } from "@/components/app/portal/portal-shell"

// ---------------------------------------------------------------------------
// API shapes (portal summary + teacher-scoped resources)
// ---------------------------------------------------------------------------

export interface TeacherClass {
  id: string
  name: string
  nameAr: string
  studentCount: number
  isHomeroom: boolean
}

export interface TodayLesson {
  classRoom: { name: string; nameAr: string }
  subject: { name: string; nameAr: string }
  startTime: string
  endTime: string
  dayOfWeek: number
}

export interface TeacherSummary {
  role: string
  teacher: { id?: string | null; fullName: string; fullNameAr?: string | null } | null
  classes: TeacherClass[]
  todayLessons: TodayLesson[]
  ungradedCount: number
  pendingAppointments: number
  unreadMessages: number
  unreadNotifications: number
}

export interface PersonRef {
  fullName?: string | null
  fullNameAr?: string | null
  /** Some endpoints (appointments parent) send `name` instead of `fullName`. */
  name?: string | null
}

export interface AppointmentItem {
  id: string
  status: string
  preferredAt: string | null
  reason: string | null
  parent: PersonRef | string | null
  student: PersonRef | string | null
  proposedAt: string | null
  responseNote: string | null
}

export interface ClassSubjectRef {
  classSubjectId: string
  subjectId: string
  name: string
  nameAr: string
  /** Employee id of the assigned subject teacher (used to filter pickers). */
  teacherId?: string | null
}

/** A class with its subject assignments (used for subject pickers + gradebook). */
export interface ClassDetail {
  id: string
  name: string
  nameAr: string
  subjects: ClassSubjectRef[]
}

export interface LessonItem {
  id: string
  title: string
  titleAr?: string | null
  content?: string | null
  videoUrl?: string | null
  materialUrl?: string | null
  orderIndex?: number | null
}

export interface CourseItem {
  id: string
  title: string
  titleAr?: string | null
  description?: string | null
  status: string
  lessonCount?: number
  classRoom?: { id?: string; name: string; nameAr: string } | null
  subject?: { id?: string; name: string; nameAr: string } | null
  lessons?: LessonItem[]
}

export interface AssignmentItem {
  id: string
  title: string
  titleAr?: string | null
  description?: string | null
  dueDate?: string | null
  maxScore?: number | null
  classRoom?: { name: string; nameAr: string } | null
  subject?: { name: string; nameAr: string } | null
  submissionCount?: number
  canManage?: boolean
  canGrade?: boolean
}

export interface SubmissionItem {
  studentId: string
  studentNo: string
  fullName: string
  fullNameAr?: string | null
  status: string
  submittedAt?: string | null
  late?: boolean
  score?: number | null
  feedback?: string | null
  content?: string | null
  fileUrl?: string | null
}

export interface GradeRecord {
  id: string
  type: string
  score: number
  maxScore: number
  note?: string | null
}

export interface GradeStudent {
  studentId: string
  studentNo: string
  fullName: string
  fullNameAr?: string | null
  records: GradeRecord[]
}

export interface TermItem {
  id: string
  name: string
  nameAr?: string | null
  isActive?: boolean
}

export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED"

export const ATTENDANCE_STATUSES: AttendanceStatus[] = ["PRESENT", "ABSENT", "LATE", "EXCUSED"]

export const GRADE_TYPES = ["QUIZ", "TEST", "HOMEWORK", "PARTICIPATION", "PROJECT"] as const
export type GradeType = (typeof GRADE_TYPES)[number]

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Normalizes list responses that may arrive as a bare array or `{ items: [] }`. */
export function listOf<T>(data: T[] | { items?: T[] } | null | undefined): T[] {
  if (!data) return []
  return Array.isArray(data) ? data : (data.items ?? [])
}

/** Bilingual display for `name` / `nameAr` pairs. */
export function bi(name: string | null | undefined, nameAr: string | null | undefined, locale: Locale): string {
  const en = name ?? ""
  const ar = nameAr ?? ""
  if (locale === "ar" && ar) return ar
  return en || ar || "—"
}

/** Display name for a person that may arrive as `{ fullName, fullNameAr }`, `{ name }` or a plain string. */
export function personName(p: PersonRef | string | null | undefined, locale: Locale): string {
  if (!p) return "—"
  if (typeof p === "string") return p
  return bi(p.fullName ?? p.name ?? "", p.fullNameAr, locale)
}

/** Dictionary key (inside grades.*) for a grade record type. */
export function gradeTypeKey(type: string): "quiz" | "test" | "homeworkType" | "participation" | "project" {
  switch (type) {
    case "TEST":
      return "test"
    case "HOMEWORK":
      return "homeworkType"
    case "PARTICIPATION":
      return "participation"
    case "PROJECT":
      return "project"
    default:
      return "quiz"
  }
}

/** Dictionary key (inside appointments.*) for an appointment status. */
export function appointmentStatusKey(status: string): string {
  switch (status) {
    case "APPROVED":
      return "statusApproved"
    case "DECLINED":
      return "statusDeclined"
    case "RESCHEDULED":
      return "statusRescheduled"
    case "COMPLETED":
      return "statusCompleted"
    default:
      return "statusPending"
  }
}

/** Badge variant for an appointment status. */
export function appointmentStatusVariant(status: string): "secondary" | "success" | "destructive" | "warning" | "info" {
  switch (status) {
    case "APPROVED":
      return "success"
    case "DECLINED":
      return "destructive"
    case "RESCHEDULED":
      return "info"
    case "COMPLETED":
      return "secondary"
    default:
      return "warning"
  }
}

/** HH:mm slice for timetable times so they stay machine-readable. */
export function timeLabel(v: string | null | undefined): string {
  return (v ?? "").slice(0, 5)
}

/** datetime-local value → ISO string (or undefined when empty/invalid). */
export function toIsoLocal(value: string): string | undefined {
  if (!value) return undefined
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}

/** ISO string → datetime-local input value (local time). */
export function toDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Client-side percentage average across a student's grade records. */
export function studentAverage(records: GradeRecord[]): number | null {
  const valid = records.filter((r) => r.maxScore > 0)
  if (valid.length === 0) return null
  const sum = valid.reduce((acc, r) => acc + (r.score / r.maxScore) * 100, 0)
  return Math.round(sum / valid.length)
}

/**
 * Loads the active-year classes with their subject assignments.
 * GET /api/v1/classes includes `classSubjects` (id + subject + teacher) —
 * this is the authoritative source for classSubjectId resolution.
 */
export async function fetchClassDetails(): Promise<ClassDetail[]> {
  const rows = listOf<{
    id: string
    name: string
    nameAr: string
    classSubjects?: {
      id: string
      subjectId: string
      teacherId?: string | null
      teacher?: { id?: string | null }
      subject: { name: string; nameAr: string }
    }[]
  }>(await loadJson("/api/v1/classes"))
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    nameAr: c.nameAr,
    subjects: (c.classSubjects ?? []).map((cs) => ({
      classSubjectId: cs.id,
      subjectId: cs.subjectId,
      name: cs.subject?.name ?? "",
      nameAr: cs.subject?.nameAr ?? "",
      teacherId: cs.teacherId ?? cs.teacher?.id ?? null,
    })),
  }))
}

/**
 * Loads the term list. GET /api/v1/terms is the contract endpoint; if it is
 * not available yet we fall back to the terms nested in GET /api/v1/academic-years.
 */
export async function fetchTermsWithFallback(): Promise<TermItem[]> {
  try {
    return listOf<TermItem>(await loadJson("/api/v1/terms"))
  } catch {
    const years = listOf<{ isActive?: boolean; terms?: TermItem[] }>(await loadJson("/api/v1/academic-years"))
    const active = years.find((y) => y.isActive) ?? years[0]
    return active?.terms ?? []
  }
}

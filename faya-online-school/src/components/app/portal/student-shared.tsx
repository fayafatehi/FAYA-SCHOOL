"use client"

import { formatDate, formatDateTime, toDateString } from "@/lib/utils"
import { ApiError } from "@/components/app/api-client"
import type { Dictionary } from "@/components/app/locale-provider"

// -----------------------------------------------------------------------------
// API shapes (contract: /api/v1 portal endpoints)
// -----------------------------------------------------------------------------

export interface Ref {
  name: string
  nameAr?: string | null
}

export interface StudentSummary {
  role: string
  student: { fullName: string; fullNameAr: string | null; studentNo: string }
  classRoom: Ref | null
  unreadMessages: number
  unreadNotifications: number
  attendanceRate: number | null
  upcomingAssignments: SummaryAssignment[]
  upcomingExams: SummaryExam[]
  recentGrades: SummaryGrade[]
}

export interface SummaryAssignment {
  id: string
  title: string
  titleAr?: string | null
  dueDate: string | null
  maxScore: number
  subject: Ref
  mySubmission: { status: string; submittedAt: string | null; score: number | null; feedback: string | null } | null
}

export interface SummaryExam {
  id: string
  title: string
  titleAr?: string | null
  type: string
  examDate: string
  durationMin: number
  totalScore: number
  subject: Ref
}

export interface SummaryGrade {
  id: string
  type: string
  score: number
  maxScore: number
  subject: Ref
  createdAt: string
}

export interface CourseListItem {
  id: string
  title: string
  titleAr?: string | null
  description?: string | null
  subject: Ref
  lessonCount?: number
  _count?: { lessons?: number }
}

export interface CourseDetail extends CourseListItem {
  lessons: LessonItem[]
}

export interface LessonItem {
  id: string
  title: string
  titleAr?: string | null
  content?: string | null
  videoUrl?: string | null
  materialUrl?: string | null
  orderIndex: number
}

export interface AssignmentItem {
  id: string
  title: string
  titleAr?: string | null
  description?: string | null
  dueDate: string | null
  maxScore: number
  subject: Ref
  mySubmission: SubmissionInfo | null
}

export interface SubmissionInfo {
  status: string
  submittedAt: string | null
  score?: number | null
  feedback?: string | null
  content?: string | null
  fileUrl?: string | null
}

export interface ExamItem {
  id: string
  title: string
  titleAr?: string | null
  type: string
  examDate: string
  closesAt?: string | null
  durationMin: number
  maxAttempts: number
  attemptsUsed?: number
  totalScore: number
  subject: Ref
  classRoom?: Ref | null
}

export interface TermItem {
  id: string
  name: string
  nameAr?: string | null
  isActive?: boolean
}

export interface GradeItem {
  id: string
  type: string
  score: number
  maxScore: number
  note?: string | null
  subject: Ref
  classRoom?: Ref | null
  createdAt: string
}

export interface ReportCardItem {
  id: string
  term: { id: string; name: string; nameAr?: string | null }
  totalScore?: number | null
  average?: number | null
  rank?: number | null
  comment?: string | null
  publishedAt?: string | null
  version?: { number: number; date: string } | null
  lines: { subject: Ref; recordCount: number; average: number }[]
}

export interface MessageItem {
  id: string
  subject: string
  body: string
  createdAt: string
  readAt?: string | null
  sender?: PersonRef | null
  recipient?: PersonRef | null
}

export interface PersonRef {
  id: string
  name?: string | null
  fullName?: string | null
  role?: string
}

export interface ContactItem {
  id: string
  name: string
  role?: string
}

export interface NotificationItem {
  id: string
  title: string
  titleAr?: string | null
  body: string
  bodyAr?: string | null
  type?: string
  link?: string | null
  readAt?: string | null
  createdAt: string
}

/** List endpoints return `{ items: [...] }`; tolerate a bare array too. */
export function asItems<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[]
  if (data && typeof data === "object" && Array.isArray((data as { items?: unknown }).items)) {
    return (data as { items: T[] }).items
  }
  return []
}

// -----------------------------------------------------------------------------
// Bilingual + formatting helpers (RTL-safe)
// -----------------------------------------------------------------------------

export function pick(locale: string, en: string | null | undefined, ar: string | null | undefined): string {
  if (locale === "ar" && ar) return ar
  return en ?? ar ?? "—"
}

export function refName(locale: string, ref: Ref | null | undefined): string {
  if (!ref) return "—"
  return pick(locale, ref.name, ref.nameAr)
}

export function personName(p: PersonRef | null | undefined): string {
  if (!p) return "—"
  return p.name ?? p.fullName ?? "—"
}

/** Date/time wrapped for consistent digits inside RTL copy. */
export function DateText({ date, time = false, locale }: { date: string | null | undefined; time?: boolean; locale: string }) {
  const text = time ? formatDateTime(date, locale) : formatDate(date, locale)
  return (
    <span dir="ltr" className="inline-block">
      {text}
    </span>
  )
}

export function isLate(dueDate: string | null | undefined, submittedAt: string | null | undefined): boolean {
  if (!dueDate || !submittedAt) return false
  return new Date(submittedAt).getTime() > new Date(dueDate).getTime()
}

/** YYYY-MM-DD bucket key for grouping (exam schedule by date). */
export function toDayKey(date: string | null | undefined): string {
  if (!date) return "—"
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return date.slice(0, 10)
  return toDateString(d)
}

/** Grades record type → dictionary label (grades.quiz / test / homeworkType / participation / project). */
export function gradeTypeLabel(grades: Dictionary["grades"], type: string): string {
  switch (type) {
    case "QUIZ":
      return grades.quiz
    case "TEST":
      return grades.test
    case "HOMEWORK":
      return grades.homeworkType
    case "PARTICIPATION":
      return grades.participation
    case "PROJECT":
      return grades.project
    default:
      return type
  }
}

/** Exam type → closest existing label, else the raw type. */
export function examTypeLabel(grades: Dictionary["grades"], type: string): string {
  if (type === "QUIZ") return grades.quiz
  if (type === "TEST") return grades.test
  return type
}

// -----------------------------------------------------------------------------
// Multipart upload (apiRequest forces a JSON content-type, so POST FormData here)
// -----------------------------------------------------------------------------

export async function postForm<T>(url: string, form: FormData): Promise<T> {
  const res = await fetch(url, { method: "POST", body: form })
  let body: { ok?: boolean; data?: T; error?: { code: string; message: string } } | null = null
  try {
    body = await res.json()
  } catch {
    // non-JSON response
  }
  if (!res.ok || !body?.ok) {
    throw new ApiError(body?.error?.code ?? "ERROR", body?.error?.message ?? "Request failed")
  }
  return body.data as T
}

// -----------------------------------------------------------------------------
// Client-side upload validation (pdf/png/jpg/webp/doc/docx/txt, ≤ 10 MB)
// -----------------------------------------------------------------------------

export const MAX_UPLOAD_MB = 10
const ALLOWED_EXTENSIONS = ["pdf", "png", "jpg", "jpeg", "webp", "doc", "docx", "txt"]

export type UploadValidation = "OK" | "TOO_LARGE" | "BAD_TYPE"

export function validateUploadFile(file: File | null | undefined): UploadValidation {
  if (!file) return "OK"
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) return "TOO_LARGE"
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : ""
  const mimeOk =
    file.type.startsWith("image/") ||
    file.type === "application/pdf" ||
    file.type === "text/plain" ||
    file.type.includes("msword") ||
    file.type.includes("wordprocessingml")
  if (ALLOWED_EXTENSIONS.includes(ext) || mimeOk) return "OK"
  return "BAD_TYPE"
}

"use client"

import { useEffect, useRef } from "react"
import { usePortalResource } from "@/components/app/portal/portal-shell"
import { type Dictionary, type Locale } from "@/components/app/locale-provider"

/**
 * Shared types + helpers for the PARENT portal panels.
 *
 * Every remote shape here is rendered defensively (optional chaining +
 * fallbacks) because the portal API routes are built in parallel: list
 * responses may arrive as a bare array or wrapped in `{ items: [...] }`,
 * subject/name fields may be nested objects or flat strings.
 */

// ---------------------------------------------------------------- shapes

export interface ParentSubmission {
  studentId?: string
  status?: string | null
  score?: number | null
  feedback?: string | null
  submittedAt?: string | null
}

export interface SubjectRef {
  name?: string | null
  nameAr?: string | null
}

export interface ParentAssignmentItem {
  id: string
  title?: string | null
  titleAr?: string | null
  dueDate?: string | null
  due?: string | null
  maxScore?: number | null
  subject?: SubjectRef | string | null
  mySubmissions?: ParentSubmission[]
}

export interface ParentRecentGrade {
  id?: string
  type?: string | null
  score?: number | null
  maxScore?: number | null
  subject?: SubjectRef | string | null
}

export interface ChildSummary {
  studentId: string
  fullName?: string | null
  fullNameAr?: string | null
  studentNo?: string | null
  className?: string | null
  classNameAr?: string | null
  outstandingBalance?: number | null
  absenceCountThisMonth?: number | null
  attendanceRate?: number | null
  upcomingAssignments?: ParentAssignmentItem[]
  recentGrades?: ParentRecentGrade[]
}

export interface PortalSummary {
  role?: string
  children?: ChildSummary[]
  unreadMessages?: number | null
  unreadNotifications?: number | null
}

export interface ExamItem {
  id?: string
  title?: string | null
  titleAr?: string | null
  type?: string | null
  date?: string | null
  examDate?: string | null
  startTime?: string | null
  durationMinutes?: number | null
  duration?: number | null
  totalScore?: number | null
  maxScore?: number | null
  subject?: SubjectRef | string | null
}

export interface GradeItem {
  id?: string
  type?: string | null
  score?: number | null
  maxScore?: number | null
  note?: string | null
  createdAt?: string | null
  subject?: SubjectRef | string | null
}

export interface ReportCardLine {
  classSubjectId?: string | null
  subject?: SubjectRef | string | null
  /** Aggregated per-subject average percentage (1 decimal). */
  recordCount?: number | null
  average?: number | null
  score?: number | null
  maxScore?: number | null
}

export interface ReportCardItem {
  id?: string
  term?: SubjectRef | string | null
  termName?: string | null
  average?: number | null
  rank?: number | null
  comment?: string | null
  publishedAt?: string | null
  publishedOn?: string | null
  version?: { number: number; date: string } | null
  lines?: ReportCardLine[]
}

export interface FeeInvoice {
  id?: string
  invoiceNo?: string | null
  title?: string | null
  issueDate?: string | null
  total?: number | null
  paid?: number | null
  /** M3: the server sends the owed amount from the one rule. */
  balance?: number | null
  credited?: number | null
  /** M3: the family sees its APPROVED credit notes. */
  /** M4: the part whose date has passed, worked out by the server. */
  overdueAmount?: number
  creditNotes?: { id: string; creditNo: string; amount: number; createdAt: string }[]
  /** M4: the plan under the invoice — what each part still holds. */
  instalments?: { number: number; dueDate: string; amount: number; openAmount: number }[]
  status?: string | null
}

export interface FeePayment {
  id?: string
  amount?: number | null
  method?: string | null
  reference?: string | null
  createdAt?: string | null
}

export interface AbsenceMonth {
  month?: string | null
  present?: number | null
  late?: number | null
  absent?: number | null
  excused?: number | null
  rate?: number | null
}

export interface AbsenceRecord {
  id?: string
  date?: string | null
  status?: string | null
  minutesLate?: number | null
  absenceReason?: string | null
  approvalStatus?: string | null
}

export interface PermissionRequestItem {
  id?: string
  studentId?: string | null
  student?: { fullName?: string | null; fullNameAr?: string | null; studentNo?: string | null } | null
  type?: string | null
  details?: string | null
  status?: string | null
  decisionNote?: string | null
  decidedAt?: string | null
  createdAt?: string | null
}

export interface AppointmentItem {
  id?: string
  teacherId?: string | null
  teacher?: { id?: string | null; fullName?: string | null; fullNameAr?: string | null; name?: string | null } | null
  teacherName?: string | null
  studentId?: string | null
  student?: { fullName?: string | null; fullNameAr?: string | null } | null
  preferredAt?: string | null
  proposedAt?: string | null
  status?: string | null
  reason?: string | null
  responseNote?: string | null
  createdAt?: string | null
}

export interface MessageItem {
  id?: string
  subject?: string | null
  body?: string | null
  senderId?: string | null
  sender?: { id?: string | null; name?: string | null; fullName?: string | null } | null
  senderName?: string | null
  recipientId?: string | null
  recipient?: { id?: string | null; name?: string | null; fullName?: string | null } | null
  recipientName?: string | null
  readAt?: string | null
  createdAt?: string | null
}

export interface ContactItem {
  id: string
  name?: string | null
  role?: string | null
}

export interface TermItem {
  id: string
  name?: string | null
  nameAr?: string | null
  isActive?: boolean
}

// ---------------------------------------------------------------- helpers

/** Accepts a bare array or `{ items: [...] }` / `{ data: [...] }` wrapper. */
export function listOf<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[]
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>
    if (Array.isArray(obj.items)) return obj.items as T[]
    if (Array.isArray(obj.data)) return obj.data as T[]
  }
  return []
}

/** Locale-aware display name for a subject/person pair or flat string. */
export function refName(ref: SubjectRef | string | null | undefined, locale: Locale): string {
  if (!ref) return "—"
  if (typeof ref === "string") return ref
  const name = locale === "ar" ? (ref.nameAr ?? ref.name) : (ref.name ?? ref.nameAr)
  return name || "—"
}

export function childName(child: ChildSummary | null | undefined, locale: Locale): string {
  if (!child) return "—"
  return (locale === "ar" ? (child.fullNameAr ?? child.fullName) : (child.fullName ?? child.fullNameAr)) ?? "—"
}

export function childClassName(child: ChildSummary | null | undefined, locale: Locale): string {
  if (!child) return "—"
  return (locale === "ar" ? (child.classNameAr ?? child.className) : (child.className ?? child.classNameAr)) ?? "—"
}

export function dueDateOf(a: ParentAssignmentItem): string | null {
  return a.dueDate ?? a.due ?? null
}

/** Submission of MY child inside an assignment's mySubmissions array. */
export function mySubmission(a: ParentAssignmentItem | undefined, studentId: string | null): ParentSubmission | null {
  const subs = a?.mySubmissions
  if (!subs || !studentId) return null
  return subs.find((s) => s?.studentId === studentId) ?? null
}

export function examDateOf(e: ExamItem): string | null {
  return e.date ?? e.examDate ?? null
}

export function examDurationOf(e: ExamItem): number | null {
  return e.durationMinutes ?? e.duration ?? null
}

export function reportCardPublishedOn(rc: ReportCardItem): string | null {
  return rc.publishedAt ?? rc.publishedOn ?? null
}

export function reportCardTermName(rc: ReportCardItem, locale: Locale): string {
  if (rc.termName) return rc.termName
  return refName(rc.term, locale)
}

/** "2026-02" / "2026-02-01" / raw label — best-effort readable month. */
export function monthLabel(month: string | null | undefined, locale: Locale): string {
  if (!month) return "—"
  const m = /^(\d{4})-(\d{1,2})/.exec(month)
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, 1)
    if (!Number.isNaN(d.getTime())) {
      return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", { year: "numeric", month: "long" }).format(d)
    }
  }
  return month
}

export function moneyOrDash(value: number | null | undefined, locale: Locale): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—"
  return new Intl.NumberFormat(locale === "ar" ? "ar-AE" : "en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value)
}

// ---------------------------------------------------------------- badge maps

type BadgeVariant = "default" | "secondary" | "destructive" | "outline" | "success" | "warning" | "info"

export function gradeTypeLabel(t: Dictionary, type: string | null | undefined): string {
  switch ((type ?? "").toUpperCase()) {
    case "QUIZ":
      return t.grades.quiz
    case "TEST":
      return t.grades.test
    case "HOMEWORK":
      return t.grades.homeworkType
    case "PARTICIPATION":
      return t.grades.participation
    case "PROJECT":
      return t.grades.project
    default:
      return type || "—"
  }
}

/** Exam type → closest existing label, else the raw value. */
export function examTypeLabel(t: Dictionary, type: string | null | undefined): string {
  const s = (type ?? "").toUpperCase()
  if (s === "QUIZ") return t.grades.quiz
  if (s === "TEST") return t.grades.test
  return type || "—"
}

export function attendanceStatusInfo(t: Dictionary, status: string | null | undefined): { label: string; variant: BadgeVariant } {
  switch ((status ?? "").toUpperCase()) {
    case "PRESENT":
      return { label: t.attendance.present, variant: "success" }
    case "LATE":
      return { label: t.attendance.late, variant: "warning" }
    case "ABSENT":
      return { label: t.attendance.absent, variant: "destructive" }
    case "EXCUSED":
      return { label: t.attendance.excused, variant: "info" }
    default:
      return { label: status || "—", variant: "outline" }
  }
}

/** absence.* has no status labels — closest existing keys live under permissionRequests. */
export function approvalStatusInfo(t: Dictionary, status: string | null | undefined): { label: string; variant: BadgeVariant } {
  switch ((status ?? "").toUpperCase()) {
    case "APPROVED":
      return { label: t.permissionRequests.statusApproved, variant: "success" }
    case "REJECTED":
    case "DECLINED":
      return { label: t.permissionRequests.statusRejected, variant: "destructive" }
    case "PENDING":
      return { label: t.permissionRequests.statusPending, variant: "warning" }
    default:
      return { label: status || "—", variant: "outline" }
  }
}

export function permissionTypeInfo(t: Dictionary, type: string | null | undefined): string {
  switch ((type ?? "").toUpperCase()) {
    case "EARLY_PICKUP":
      return t.permissionRequests.earlyPickup
    case "LEAVE":
      return t.permissionRequests.leave
    case "VISITOR":
      return t.permissionRequests.visitor
    case "OTHER":
      return t.permissionRequests.other
    default:
      return type || "—"
  }
}

export function permissionStatusInfo(t: Dictionary, status: string | null | undefined): { label: string; variant: BadgeVariant } {
  switch ((status ?? "").toUpperCase()) {
    case "APPROVED":
      return { label: t.permissionRequests.statusApproved, variant: "success" }
    case "REJECTED":
    case "DECLINED":
      return { label: t.permissionRequests.statusRejected, variant: "destructive" }
    case "PENDING":
      return { label: t.permissionRequests.statusPending, variant: "warning" }
    default:
      return { label: status || "—", variant: "outline" }
  }
}

export function invoiceStatusInfo(t: Dictionary, status: string | null | undefined): { label: string; variant: BadgeVariant } {
  const s = (status ?? "").toUpperCase()
  // Real invoice statuses: ISSUED | PARTIALLY_PAID | PAID | OVERDUE | CANCELLED | DRAFT.
  if (s === "PAID") return { label: t.feesPortal.statusPaid, variant: "success" }
  if (s === "PARTIALLY_PAID") return { label: t.feesPortal.statusPartiallyPaid, variant: "warning" }
  if (s === "OVERDUE") return { label: t.feesPortal.statusOverdue, variant: "destructive" }
  if (s === "ISSUED") return { label: t.feesPortal.statusIssued, variant: "info" }
  if (s === "CANCELLED") return { label: t.feesPortal.statusCancelled, variant: "outline" }
  if (s === "DRAFT") return { label: t.feesPortal.statusUnpaid, variant: "secondary" }
  return { label: t.feesPortal.statusUnpaid, variant: "outline" }
}

export function appointmentStatusInfo(t: Dictionary, status: string | null | undefined): { label: string; variant: BadgeVariant } {
  switch ((status ?? "").toUpperCase()) {
    case "PENDING":
      return { label: t.appointments.statusPending, variant: "warning" }
    case "APPROVED":
      return { label: t.appointments.statusApproved, variant: "success" }
    case "DECLINED":
      return { label: t.appointments.statusDeclined, variant: "destructive" }
    case "RESCHEDULED":
      return { label: t.appointments.statusRescheduled, variant: "info" }
    case "COMPLETED":
      return { label: t.appointments.statusCompleted, variant: "secondary" }
    default:
      return { label: status || "—", variant: "outline" }
  }
}

/** Submission handed in after the deadline (client-side mirror of the API rule). */
export function isLateSubmission(dueDate: string | null | undefined, submittedAt: string | null | undefined): boolean {
  if (!dueDate || !submittedAt) return false
  const due = new Date(dueDate).getTime()
  const at = new Date(submittedAt).getTime()
  if (Number.isNaN(due) || Number.isNaN(at)) return false
  return at > due
}

/** Status of MY child's submission on an assignment (or "not submitted"). */
export function submissionStatusInfo(t: Dictionary, sub: ParentSubmission | null): { label: string; variant: BadgeVariant } {
  const s = (sub?.status ?? "").toUpperCase()
  if (s === "GRADED") return { label: t.homework.statusGraded, variant: "success" }
  if (s === "SUBMITTED") return { label: t.homework.submitted, variant: "info" }
  if (s === "PENDING") return { label: t.homework.statusPending, variant: "warning" }
  if (s) return { label: t.homework.submitted, variant: "info" }
  return { label: t.homework.notSubmitted, variant: "outline" }
}

export function teacherNameOf(a: AppointmentItem, locale: Locale): string {
  const tName = locale === "ar" ? (a.teacher?.fullNameAr ?? a.teacher?.fullName) : (a.teacher?.fullName ?? a.teacher?.name)
  return a.teacherName ?? tName ?? "—"
}

export function personNameOf(
  ref: { name?: string | null; fullName?: string | null; fullNameAr?: string | null } | null | undefined,
  fallback: string | null | undefined,
  locale: Locale
): string {
  const n = locale === "ar" ? (ref?.fullNameAr ?? ref?.fullName) : (ref?.fullName ?? ref?.name)
  return n ?? fallback ?? "—"
}

// ---------------------------------------------------------------- hooks

/**
 * usePortalResource + refetch whenever `key` changes (child switch / term
 * switch). The initial mount load is handled by usePortalResource itself.
 */
export function useKeyedResource<T>(key: string | null, loader: () => Promise<T>) {
  const res = usePortalResource<T>(loader)
  const { refetch } = res
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (key !== null) refetch()
  }, [key, refetch])
  return res
}

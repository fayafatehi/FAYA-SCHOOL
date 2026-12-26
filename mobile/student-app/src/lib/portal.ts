/**
 * Portal API functions for the STUDENT app (endpoints wired into screens).
 * Endpoint methods follow the real backend routes:
 * - GET /portal/summary (role-aware; STUDENT session → student payload)
 * - GET /portal/absences?months= (self-view; NEVER send a foreign studentId)
 * - PATCH /notifications/{id}/read and PATCH /notifications/read-all
 * - GET /messages?box=…, PATCH /messages/{id} { action:"read" },
 *   GET /messages/contacts (students → teachers of their classes)
 * - POST /messages (compose)
 * Batch 2a:
 * - GET /assignments?upcoming=1 (STUDENT scope, own submission inlined)
 * - POST /assignments/{id}/submissions (multipart FormData; content ≤ 5000,
 *   optional file ≤ 10 MB with allowed extensions; re-submit allowed)
 * - GET /courses and GET /courses/{id} (published, class-scoped; lessons with
 *   completion flags for the progress bar)
 * - POST /lessons/{id}/progress { completed } (mark/unmark lesson completion)
 * Batch 2b:
 * - GET /exams, GET /exams/{id} (STUDENT scope, own class only)
 * - POST /exams/{id}/attempt (start; 409 ATTEMPT_ACTIVE → resume via GET)
 * - GET /exams/{id}/attempt (active attempt payload, server clock)
 * - PATCH /exams/{id}/attempt { answers } (autosave, ≤ 5000 chars per value)
 * - POST /exams/{id}/attempt/submit (auto-graded or awaiting teacher)
 * - GET /report-cards (published-only, own student)
 */
import { apiFetch } from './api-client';
import {
  asRecord,
  extractList,
  normalizeAbsences,
  normalizeContact,
  normalizeCourseDetail,
  normalizeCourseSummary,
  normalizeExamAttempt,
  normalizeExamDetail,
  normalizeExamListItem,
  normalizeExamSubmitResult,
  normalizeHomework,
  normalizeMessage,
  normalizeNotificationsPage,
  normalizeStudentSummary,
} from './normalize';
import { normalizeReportCards } from './report-card-utils';
import { buildSubmissionFormData } from './homework-submit';
import type {
  AbsencesPayload,
  ComposeInput,
  CourseDetail,
  CourseSummary,
  ExamAttempt,
  ExamDetail,
  ExamListItem,
  ExamSaveResult,
  ExamSubmitResult,
  HomeworkItem,
  LessonProgressResult,
  MessageContact,
  MessageItem,
  NotificationsPage,
  ReportCard,
  StudentSummary,
  SubmissionDraft,
} from './types';

export async function fetchSummary(): Promise<StudentSummary> {
  return normalizeStudentSummary(await apiFetch<unknown>('/api/v1/portal/summary?as=student'));
}

export async function fetchNotifications(): Promise<NotificationsPage> {
  return normalizeNotificationsPage(await apiFetch<unknown>('/api/v1/notifications'));
}

export async function markNotificationRead(
  id: string,
): Promise<{ id: string; readAt: string | null }> {
  return apiFetch<{ id: string; readAt: string | null }>(
    `/api/v1/notifications/${encodeURIComponent(id)}/read`,
    { method: 'PATCH' },
  );
}

export async function markAllNotificationsRead(): Promise<{ updated: number }> {
  return apiFetch<{ updated: number }>('/api/v1/notifications/read-all', { method: 'PATCH' });
}

export async function fetchMessages(box: 'inbox' | 'sent' = 'inbox'): Promise<MessageItem[]> {
  const data = await apiFetch<unknown>(`/api/v1/messages?box=${box}`);
  return extractList(asRecord(data) ?? data, ['items']).map(normalizeMessage);
}

/** PATCH /api/v1/messages/[id] with body { action: "read" } (recipient only). */
export async function markMessageRead(id: string): Promise<{ readAt: string | null }> {
  return apiFetch<{ readAt: string | null }>(`/api/v1/messages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { action: 'read' },
  });
}

export async function fetchContacts(): Promise<MessageContact[]> {
  const data = await apiFetch<unknown>('/api/v1/messages/contacts?as=student');
  return extractList(asRecord(data) ?? data, ['items']).map(normalizeContact);
}

/**
 * GET /api/v1/portal/absences?months= — STUDENT self-view. The studentId param
 * is intentionally omitted (the backend resolves the session's own profile;
 * sending a foreign id fails with 403). months is clamped server-side to 1-12.
 */
export async function fetchAbsences(months: number): Promise<AbsencesPayload> {
  const safeMonths = Math.min(12, Math.max(1, Math.round(months)));
  return normalizeAbsences(
    await apiFetch<unknown>(`/api/v1/portal/absences?months=${safeMonths}`),
  );
}

// ------------------------------------------------------- message compose

/** POST /api/v1/messages — recipients restricted by the canMessage policy. */
export async function createMessage(input: ComposeInput): Promise<{ id: string }> {
  return apiFetch<{ id: string }>('/api/v1/messages', { method: 'POST', body: input });
}

// ------------------------------------------------------ homework (batch 2a)

export type HomeworkFilter = 'upcoming' | 'all';

/**
 * GET /api/v1/assignments — STUDENT scope (role-scoped server-side to the
 * student's own class; the own submission rides inline on every row).
 * `upcoming` filters to dueDate >= now; without it the full history ships.
 */
export async function fetchHomework(filter: HomeworkFilter): Promise<HomeworkItem[]> {
  const path = filter === 'upcoming' ? '/api/v1/assignments?upcoming=1' : '/api/v1/assignments';
  const data = await apiFetch<unknown>(path);
  return extractList(asRecord(data) ?? data, ['items']).map(normalizeHomework);
}

/** Uploads can outlast the default 15s request timeout on slow networks. */
const SUBMISSION_TIMEOUT_MS = 60000;

/**
 * POST /api/v1/assignments/{id}/submissions — multipart FormData (text
 * `content` and/or a `file`). The FormData body is passed through the api
 * client untouched (it detects FormData and skips its JSON Content-Type so
 * the runtime can add the multipart boundary). Re-submitting updates the
 * existing submission; the server computes the late flag and returns
 * { submittedAt, late }.
 */
export async function submitAssignment(
  id: string,
  draft: SubmissionDraft,
): Promise<{ submittedAt: string | null; late: boolean }> {
  const form = await buildSubmissionFormData(draft);
  return apiFetch<{ submittedAt: string | null; late: boolean }>(
    `/api/v1/assignments/${encodeURIComponent(id)}/submissions`,
    { method: 'POST', body: form, timeoutMs: SUBMISSION_TIMEOUT_MS },
  );
}

// ------------------------------------------------------ courses (batch 2a)

/** GET /api/v1/courses — STUDENT scope: published own-class + school-wide. */
export async function fetchCourses(): Promise<CourseSummary[]> {
  const data = await apiFetch<unknown>('/api/v1/courses');
  return extractList(asRecord(data) ?? data, ['items']).map(normalizeCourseSummary);
}

/** GET /api/v1/courses/{id} — detail with lessons (orderIndex order) + completion flags. */
export async function fetchCourseDetail(id: string): Promise<CourseDetail> {
  return normalizeCourseDetail(
    await apiFetch<unknown>(`/api/v1/courses/${encodeURIComponent(id)}`),
  );
}

/** POST /api/v1/lessons/{id}/progress — mark/unmark completion (STUDENT only). */
export async function setLessonProgress(
  lessonId: string,
  completed: boolean,
): Promise<LessonProgressResult> {
  return apiFetch<LessonProgressResult>(
    `/api/v1/lessons/${encodeURIComponent(lessonId)}/progress`,
    { method: 'POST', body: { completed } },
  );
}

// ------------------------------------------------------- exams (batch 2b)

/** GET /api/v1/exams — STUDENT scope: own class only, no DRAFT, examDate asc. */
export async function fetchExams(): Promise<ExamListItem[]> {
  const data = await apiFetch<unknown>('/api/v1/exams');
  return extractList(asRecord(data) ?? data, ['items']).map(normalizeExamListItem);
}

/** GET /api/v1/exams/{id} — detail with own results + bestScore + activeAttempt. */
export async function fetchExamDetail(id: string): Promise<ExamDetail> {
  return normalizeExamDetail(
    await apiFetch<unknown>(`/api/v1/exams/${encodeURIComponent(id)}`),
  );
}

/**
 * POST /api/v1/exams/{id}/attempt — starts an attempt. Throws ApiError for
 * the take screen: 409 EXAM_NOT_OPEN (details may carry opensAt), 409
 * ATTEMPT_ACTIVE (resume via fetchExamAttempt), 403 (no student profile).
 */
export async function startExamAttempt(id: string): Promise<ExamAttempt> {
  return normalizeExamAttempt(
    await apiFetch<unknown>(`/api/v1/exams/${encodeURIComponent(id)}/attempt`, {
      method: 'POST',
    }),
  );
}

/** GET /api/v1/exams/{id}/attempt — active:false or the full attempt payload. */
export async function fetchExamAttempt(id: string): Promise<ExamAttempt> {
  return normalizeExamAttempt(
    await apiFetch<unknown>(`/api/v1/exams/${encodeURIComponent(id)}/attempt`),
  );
}

/**
 * PATCH /api/v1/exams/{id}/attempt — autosave. Values are the exact option
 * strings for MCQ/TRUE_FALSE and ≤ 5000 chars of text otherwise. Throws 409
 * EXAM_TIME_EXPIRED past startedAt + durationMin + 30s grace.
 */
export async function saveExamAttempt(
  id: string,
  answers: Record<string, string>,
): Promise<ExamSaveResult> {
  return apiFetch<ExamSaveResult>(`/api/v1/exams/${encodeURIComponent(id)}/attempt`, {
    method: 'PATCH',
    body: { answers },
  });
}

/**
 * POST /api/v1/exams/{id}/attempt/submit — late submissions are accepted
 * (server clamps submittedAt to the deadline); GRADED = auto-graded.
 */
export async function submitExamAttempt(
  id: string,
  answers: Record<string, string>,
): Promise<ExamSubmitResult> {
  return normalizeExamSubmitResult(
    await apiFetch<unknown>(`/api/v1/exams/${encodeURIComponent(id)}/attempt/submit`, {
      method: 'POST',
      body: { answers },
    }),
  );
}

// -------------------------------------------------- report cards (batch 2b)

/**
 * GET /api/v1/report-cards — STUDENT self-view. No studentId is sent (the
 * backend resolves the session's own profile; a foreign id → 403).
 */
export async function fetchReportCards(): Promise<ReportCard[]> {
  return normalizeReportCards(await apiFetch<unknown>('/api/v1/report-cards'));
}

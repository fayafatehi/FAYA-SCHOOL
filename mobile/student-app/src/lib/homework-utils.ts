/**
 * Pure data-shaping helpers for the Homework screens (batch 2a).
 * The locked batch-2a badge contract: PENDING → neutral, SUBMITTED → saffron
 * ('warn'), GRADED → teal ('ok'), late → danger dot. A missing submission row
 * stays "not submitted" (danger), consistent with the batch-1 overview.
 * No react-native imports — this module is unit-tested with ts-jest.
 */
import type { TranslationKey } from '@/i18n/en';
import type { HomeworkItem, HomeworkSubmissionView } from './types';
import type { PillTone } from './tone';

export type SubmissionViewStatus = 'not_submitted' | 'pending' | 'submitted' | 'graded';

/**
 * Maps the student's own submission (or its absence) to a UI status.
 * Unlike the batch-1 `assignmentStatus` helper, a PENDING row stays `pending`
 * (the locked homework-list contract renders it as a neutral badge) instead
 * of collapsing into `not_submitted`.
 */
export function submissionViewStatus(
  submission: Pick<HomeworkSubmissionView, 'status' | 'score'> | null | undefined,
): SubmissionViewStatus {
  if (!submission) return 'not_submitted';
  const score = submission.score;
  if (score !== null && score !== undefined && Number.isFinite(Number(score))) return 'graded';
  const status = String(submission.status ?? '').trim().toUpperCase();
  if (status === 'GRADED') return 'graded';
  if (status === 'PENDING') return 'pending';
  if (status === '') return 'not_submitted';
  return 'submitted';
}

/** Locked batch-2a tone mapping (saffron = 'warn', teal family = 'ok'). */
export const SUBMISSION_TONES: Record<SubmissionViewStatus, PillTone> = {
  not_submitted: 'danger',
  pending: 'neutral',
  submitted: 'warn',
  graded: 'ok',
};

/** Labels reuse the overview dictionary keys (same wording, same locales). */
export const SUBMISSION_LABEL_KEYS: Record<SubmissionViewStatus, TranslationKey> = {
  not_submitted: 'overview.notSubmitted',
  pending: 'overview.pending',
  submitted: 'overview.submitted',
  graded: 'overview.graded',
};

/** True when the due date has passed (invalid/missing dates never count). */
export function isOverdue(dueDateIso: string | null | undefined, now: Date): boolean {
  if (!dueDateIso) return false;
  const due = new Date(dueDateIso);
  if (Number.isNaN(due.getTime())) return false;
  return due.getTime() < now.getTime();
}

/**
 * Row-level overdue indicator: only when the work is still outstanding
 * (not submitted / pending) and the due date has passed. Graded or submitted
 * rows are never flagged overdue (a late flag covers those instead).
 */
export function homeworkRowOverdue(item: HomeworkItem, now: Date): boolean {
  const status = submissionViewStatus(item.mySubmission);
  return (status === 'not_submitted' || status === 'pending') && isOverdue(item.dueDate, now);
}

/** Submission late flag (server-computed against the due date). */
export function isLateSubmissionView(submission: HomeworkSubmissionView | null | undefined): boolean {
  return submission?.late === true;
}

/** Assignment lifecycle: CLOSED hides the submit form (DRAFT/PUBLISHED/CLOSED). */
export function isClosedAssignment(item: Pick<HomeworkItem, 'status'>): boolean {
  return String(item.status ?? '').trim().toUpperCase() === 'CLOSED';
}

/** A submission exists when the student has a row with real content or a file. */
export function hasExistingSubmission(item: Pick<HomeworkItem, 'mySubmission'>): boolean {
  const sub = item.mySubmission;
  if (!sub) return false;
  const status = String(sub.status ?? '').trim().toUpperCase();
  const submittedOrGraded = status === 'SUBMITTED' || status === 'GRADED';
  const hasMaterial = (sub.content ?? '').trim().length > 0 || (sub.fileUrl ?? '').trim().length > 0;
  return submittedOrGraded || (status === 'PENDING' && hasMaterial);
}

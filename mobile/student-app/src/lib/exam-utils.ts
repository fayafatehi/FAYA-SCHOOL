/**
 * Pure data-shaping helpers for the Exams screens (batch 2b).
 * The server owns the clock: isAttemptOpen only mirrors the examDate−15min
 * window so the UI can pre-gate the CTA — the POST /attempt response
 * (EXAM_NOT_OPEN / ATTEMPT_ACTIVE) is always the final authority.
 * No react-native imports — this module is unit-tested with ts-jest.
 */
import type { TranslationKey } from '@/i18n/en';
import { localizedText } from './summary-utils';
import type { PillTone } from './tone';
import type { ExamListItem, ExamQuestion, ExamSubmitResult, Locale } from './types';

/** The server opens a PUBLISHED exam at examDate−15min (EXAM_NOT_OPEN before). */
export const ATTEMPT_OPEN_WINDOW_MINUTES = 15;
/** Backend max saved-answer length (mirrors the assignment MAX_CONTENT rule). */
export const ANSWER_MAX_CHARS = 5000;

export type AttemptOpenState = {
  open: boolean;
  /** The moment the attempt window opens (examDate−15min); null when unknown/never. */
  opensAt: Date | null;
};

function windowOpensAt(examDate: Date): Date {
  return new Date(examDate.getTime() - ATTEMPT_OPEN_WINDOW_MINUTES * 60 * 1000);
}

/**
 * Client-side mirror of the server attempt window:
 * - CLOSED → never open, opensAt null.
 * - not PUBLISHED (SCHEDULED/unknown) → closed, opensAt = examDate−15min when
 *   the date parses (drives the "opens on …" hint).
 * - PUBLISHED with a parseable date → open from examDate−15min onward.
 * - PUBLISHED with a missing/invalid date → open (the server decides; the
 *   client must not block on data it cannot parse).
 */
export function isAttemptOpen(
  exam: Pick<ExamListItem, 'status' | 'examDate'>,
  now: Date,
): AttemptOpenState {
  const status = String(exam.status ?? '').trim().toUpperCase();
  const date = exam.examDate ? new Date(exam.examDate) : null;
  const dateValid = date !== null && !Number.isNaN(date.getTime());
  if (status === 'CLOSED') return { open: false, opensAt: null };
  if (status !== 'PUBLISHED') {
    return { open: false, opensAt: dateValid ? windowOpensAt(date as Date) : null };
  }
  if (!dateValid) return { open: true, opensAt: null };
  const opensAt = windowOpensAt(date as Date);
  return { open: now.getTime() >= opensAt.getTime(), opensAt };
}

export type RemainingTime = {
  totalSeconds: number;
  hours: number;
  minutes: number;
  seconds: number;
};

/** Splits a countdown into h/m/s (negative/invalid input clamps to zero). */
export function formatRemaining(seconds: number | null | undefined): RemainingTime {
  const raw = Number(seconds);
  const total = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  return {
    totalSeconds: total,
    hours: Math.floor(total / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** Clock label "1:02:05" / "02:05" (Western digits in both locales, like dates). */
export function formatRemainingClock(seconds: number | null | undefined): string {
  const parts = formatRemaining(seconds);
  if (parts.hours > 0) return `${parts.hours}:${pad2(parts.minutes)}:${pad2(parts.seconds)}`;
  return `${pad2(parts.minutes)}:${pad2(parts.seconds)}`;
}

const QUESTION_TYPE_KEYS: Record<string, TranslationKey> = {
  MCQ: 'examTake.type.MCQ',
  TRUE_FALSE: 'examTake.type.TRUE_FALSE',
  SHORT_ANSWER: 'examTake.type.SHORT_ANSWER',
  ESSAY: 'examTake.type.ESSAY',
};

/** Localized label key for a question type; unknown types fall back to null. */
export function questionTypeKey(type: string | null | undefined): TranslationKey | null {
  const key = String(type ?? '').trim().toUpperCase();
  return QUESTION_TYPE_KEYS[key] ?? null;
}

/**
 * TRUE_FALSE/MCQ render option buttons; everything else (short answer, essay
 * and any unknown type) is a free-text field. TRUE_FALSE without shipped
 * options also falls back to text so the student is never stuck.
 */
export function isTextAnswerQuestion(question: Pick<ExamQuestion, 'type' | 'options'>): boolean {
  const key = String(question.type ?? '').trim().toUpperCase();
  if (key === 'MCQ') return false;
  if (key === 'TRUE_FALSE') return !(question.options && question.options.length > 0);
  return true;
}

/** Question text for the UI locale: textAr wins in Arabic when present. */
export function questionText(
  question: Pick<ExamQuestion, 'text' | 'textAr'>,
  locale: Locale,
): string {
  return localizedText(question.text, question.textAr, locale);
}

export type AnswerProgress = {
  answered: number;
  total: number;
  unanswered: number;
};

/**
 * Counts non-empty (trimmed) answers across the attempt questions. Blank
 * strings and answers for unknown question ids never count as answered.
 */
export function answerProgress(
  answers: Record<string, string>,
  questions: ReadonlyArray<Pick<ExamQuestion, 'id'>>,
): AnswerProgress {
  const total = questions.length;
  const answered = questions.filter((question) => {
    const value = answers?.[question.id];
    return typeof value === 'string' && value.trim().length > 0;
  }).length;
  return { answered, total, unanswered: Math.max(0, total - answered) };
}

/**
 * The form in which an answer travels: trimmed and capped at the backend's
 * 5000-char limit. Compare answers in this form, or a space at the end of a
 * typed answer makes it look unsaved forever (P1).
 */
export function normalizeAnswer(value: string | null | undefined): string {
  return String(value ?? '').trim().slice(0, ANSWER_MAX_CHARS);
}

/**
 * The answers this phone knows, ready to send. An erased answer is there as
 * '' so that the server erases it too. A question never answered here is left
 * out: sending '' for it would erase an answer given on the website (P1).
 * Ids outside the attempt's questions are dropped.
 */
export function buildSavePayload(
  answers: Record<string, string>,
  validIds: ReadonlyArray<string> | ReadonlySet<string>,
): Record<string, string> {
  const allowed = validIds instanceof Set ? validIds : new Set(validIds);
  const payload: Record<string, string> = {};
  for (const id of allowed) {
    const value = answers?.[id];
    if (typeof value === 'string') payload[id] = normalizeAnswer(value);
  }
  return payload;
}

export type SubmitOutcome = {
  /** The hand-in arrived (404 on a repeat means the first try did land). */
  handedIn: boolean;
  /** The student should be able to try again with the answers kept. */
  retryable: boolean;
};

/**
 * Hand-in failure contract: the server answers 404 NOT_FOUND when there is no
 * IN_PROGRESS attempt any more — on a retry that means the first hand-in did
 * arrive, so the screen shows the attempt as handed in. On a FIRST try the
 * screen must ask GET attempt whether one is still active before claiming
 * anything (N1d). Every other failure keeps the answers and lets the student
 * try again.
 */
export function resolveSubmitOutcome(status: number | null | undefined): SubmitOutcome {
  if (status === 404) return { handedIn: true, retryable: false };
  return { handedIn: false, retryable: true };
}

/**
 * Which hand-in failures the screen must retry BY ITSELF every few seconds
 * until the hand-in arrives (N1c): a lost connection (no answer / status 0,
 * ApiError NETWORK_ERROR and TIMEOUT both carry status 0) and a server error
 * (5xx). The time being over retries the same way. Any other refusal (4xx)
 * is shown and stops — the student decides what to do next.
 */
export function isAutoRetrySubmitStatus(status: number | null | undefined): boolean {
  if (status === null || status === undefined) return true; // no HTTP answer: connection
  if (status === 0) return true; // network error / timeout
  return status >= 500;
}

export type SubmitSummary = {
  /** True when the attempt was fully auto-graded (score + grade available). */
  graded: boolean;
  headlineKey: TranslationKey;
  detailKeys: TranslationKey[];
  score: number | null;
  /** Max of the auto-graded portion (objectiveMax), null otherwise. */
  scoreMax: number | null;
  grade: string | null;
};

/**
 * Success-screen logic for POST /attempt/submit: GRADED (or any payload that
 * carries a numeric score) → celebration card with score/grade; SUBMITTED →
 * "awaiting teacher grading" with the manual-grading note. Late submissions
 * arrive in either shape (the server clamps submittedAt), so status decides.
 */
export function summarizeSubmitResult(result: ExamSubmitResult | null | undefined): SubmitSummary {
  const status = String(result?.status ?? '').trim().toUpperCase();
  const hasScore = result?.score !== null && result?.score !== undefined;
  if (status === 'GRADED' || hasScore) {
    return {
      graded: true,
      headlineKey: 'examTake.successGradedTitle',
      detailKeys: [],
      score: result?.score ?? null,
      scoreMax: result?.objectiveMax ?? null,
      grade: result?.grade ?? null,
    };
  }
  return {
    graded: false,
    headlineKey: 'examTake.successSubmittedTitle',
    detailKeys: ['examTake.successSubmittedBody', 'examTake.manualGradingNote'],
    score: null,
    scoreMax: null,
    grade: null,
  };
}

export type StatusChip = {
  labelKey: TranslationKey | null;
  tone: PillTone;
};

/** Locked chip contract: PUBLISHED teal ('info') · SCHEDULED saffron ('warn') · CLOSED muted. */
const EXAM_STATUS_CHIPS: Record<string, StatusChip> = {
  SCHEDULED: { labelKey: 'exams.status.SCHEDULED', tone: 'warn' },
  PUBLISHED: { labelKey: 'exams.status.PUBLISHED', tone: 'info' },
  CLOSED: { labelKey: 'exams.status.CLOSED', tone: 'neutral' },
};

export function examStatusChip(status: string | null | undefined): StatusChip {
  const key = String(status ?? '').trim().toUpperCase();
  return EXAM_STATUS_CHIPS[key] ?? { labelKey: null, tone: 'neutral' };
}

/** Attempt-row chips: GRADED teal-green, SUBMITTED saffron, IN_PROGRESS teal. */
const ATTEMPT_STATUS_CHIPS: Record<string, StatusChip> = {
  GRADED: { labelKey: 'exams.resultStatus.GRADED', tone: 'ok' },
  SUBMITTED: { labelKey: 'exams.resultStatus.SUBMITTED', tone: 'warn' },
  IN_PROGRESS: { labelKey: 'exams.resultStatus.IN_PROGRESS', tone: 'info' },
};

export function attemptStatusChip(status: string | null | undefined): StatusChip {
  const key = String(status ?? '').trim().toUpperCase();
  return ATTEMPT_STATUS_CHIPS[key] ?? { labelKey: null, tone: 'neutral' };
}

const EXAM_TYPE_KEYS: Record<string, TranslationKey> = {
  QUIZ: 'exams.type.QUIZ',
  MIDTERM: 'exams.type.MIDTERM',
  FINAL: 'exams.type.FINAL',
  PRACTICE: 'exams.type.PRACTICE',
};

/** Localized exam type label key; unknown types fall back to null (raw code). */
export function examTypeKey(type: string | null | undefined): TranslationKey | null {
  const key = String(type ?? '').trim().toUpperCase();
  return EXAM_TYPE_KEYS[key] ?? null;
}

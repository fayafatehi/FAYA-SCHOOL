/**
 * Pure data-shaping helpers for the student portal summary and lists.
 * No react-native imports — this module is unit-tested with ts-jest.
 */
import type { Locale } from './types';
import type { TranslationKey } from '@/i18n/en';

const MONTHS: Record<Locale, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/**
 * Attendance rates arrive as percentages (0-100) per the API contract, but a
 * defensive fraction (0-1) is normalized too. null/undefined → null, which
 * the UI renders as "no data" (never 0%).
 */
export function attendancePercent(rate: number | null | undefined): number | null {
  if (rate === null || rate === undefined) return null;
  const value = Number(rate);
  if (!Number.isFinite(value)) return null;
  if (value > 0 && value <= 1) return Math.round(value * 100);
  return Math.round(clamp(value, 0, 100));
}

export type AssignmentStatus = 'not_submitted' | 'pending' | 'submitted' | 'graded';

/**
 * Maps a submission row (or its absence) to a UI status, mirroring the seed
 * enum (PENDING / SUBMITTED / GRADED) and the web portal conventions:
 * PENDING = recorded but not submitted, GRADED (or a numeric score) = graded,
 * anything else submitted, missing row = not submitted.
 */
export function assignmentStatus(
  submission: { status?: string | null; score?: number | null } | null | undefined,
): AssignmentStatus {
  if (!submission) return 'not_submitted';
  const score = submission.score;
  if (score !== null && score !== undefined && Number.isFinite(Number(score))) return 'graded';
  const status = String(submission.status ?? '').trim().toUpperCase();
  if (status === 'GRADED') return 'graded';
  if (status === 'PENDING' || status === '') return 'not_submitted';
  return 'submitted';
}

export function percentScore(score: number | null | undefined, maxScore: number | null | undefined): number | null {
  if (score === null || score === undefined || maxScore === null || maxScore === undefined) return null;
  const s = Number(score);
  const m = Number(maxScore);
  if (!Number.isFinite(s) || !Number.isFinite(m) || m <= 0) return null;
  return Math.round((s / m) * 100);
}

/**
 * Grade types come from GRADE_TYPES (QUIZ/TEST/HOMEWORK/PARTICIPATION/PROJECT)
 * plus exam-derived types (ASSIGNMENT/MIDTERM/…) in the live payload. Unknown
 * types map to null → the UI falls back to the raw code.
 */
const GRADE_TYPE_KEYS: Record<string, TranslationKey> = {
  QUIZ: 'grade.type.QUIZ',
  TEST: 'grade.type.TEST',
  MIDTERM: 'grade.type.MIDTERM',
  FINAL: 'grade.type.FINAL',
  HOMEWORK: 'grade.type.HOMEWORK',
  ASSIGNMENT: 'grade.type.ASSIGNMENT',
  PROJECT: 'grade.type.PROJECT',
  PARTICIPATION: 'grade.type.PARTICIPATION',
};

export function gradeTypeKey(type: string | null | undefined): TranslationKey | null {
  if (!type) return null;
  return GRADE_TYPE_KEYS[type.toUpperCase()] ?? null;
}

/** Renders "12 Mar 2026" (Western digits in both locales). Invalid input echoes raw. */
export function formatDate(iso: string | null | undefined, locale: Locale): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const months = MONTHS[locale] ?? MONTHS.en;
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

/** Renders "12 Mar 2026 · 08:05" (device-local time). */
export function formatDateTime(iso: string | null | undefined, locale: Locale): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return `${formatDate(iso, locale)} · ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Picks the AR field for Arabic UI with fallback to the EN field (and vice versa). */
export function localizedText(
  base: string | null | undefined,
  arabic: string | null | undefined,
  locale: Locale,
): string {
  if (locale === 'ar') {
    const ar = (arabic ?? '').trim();
    return ar.length > 0 ? ar : (base ?? '').trim();
  }
  const en = (base ?? '').trim();
  return en.length > 0 ? en : (arabic ?? '').trim();
}

export function initialsOf(name: string | null | undefined): string {
  const value = (name ?? '').trim();
  if (!value) return '?';
  const parts = value.split(/\s+/).slice(0, 2);
  const initials = parts.map((part) => Array.from(part)[0] ?? '').join('');
  return initials.length > 0 ? initials.toUpperCase() : '?';
}

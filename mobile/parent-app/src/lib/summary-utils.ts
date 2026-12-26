/**
 * Pure data-shaping helpers for the portal summary and lists.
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
 * defensive fraction (0-1) is normalized too.
 */
export function attendancePercent(rate: number | null | undefined): number | null {
  if (rate === null || rate === undefined) return null;
  const value = Number(rate);
  if (!Number.isFinite(value)) return null;
  if (value > 0 && value <= 1) return Math.round(value * 100);
  return Math.round(clamp(value, 0, 100));
}

/** Groups thousands with commas; up to 2 decimals; negative-safe. */
export function formatMoney(value: number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  const negative = num < 0;
  const abs = Math.abs(num);
  const rounded = Math.round(abs * 100) / 100;
  const fixed = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const out = decPart ? `${grouped}.${decPart}` : grouped;
  return negative ? `-${out}` : out;
}

export type AssignmentStatus = 'not_submitted' | 'pending' | 'submitted' | 'graded';

/**
 * Maps a submission row (or its absence) to a UI status, mirroring the web
 * portal conventions: PENDING = recorded but not submitted, GRADED (or a
 * numeric score) = graded, anything else submitted, missing row = not submitted.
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

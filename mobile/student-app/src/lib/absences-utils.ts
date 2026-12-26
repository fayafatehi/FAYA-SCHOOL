/**
 * Pure data-shaping helpers for the Absences screen.
 * No react-native imports — this module is unit-tested with ts-jest.
 */
import type { Locale, AbsenceMonth } from './types';
import type { TranslationKey } from '@/i18n/en';
import type { PillTone } from './tone';

const MONTHS: Record<Locale, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
};

/** Parses "YYYY-MM" into { year, monthIndex(0-11) }; null when malformed. */
function parseMonthKey(month: string | null | undefined): { year: number; monthIndex: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return null;
  return { year, monthIndex };
}

/** Renders a bucket key "2026-03" as "Mar 2026" / "مارس 2026". Invalid keys echo raw. */
export function monthLabel(month: string | null | undefined, locale: Locale): string {
  const parsed = parseMonthKey(month);
  if (!parsed) return String(month ?? '');
  const months = MONTHS[locale] ?? MONTHS.en;
  return `${months[parsed.monthIndex]} ${parsed.year}`;
}

/**
 * Buckets sorted oldest → newest for the monthly bar chart (the API already
 * zero-fills ascending; this defends against any reshuffling).
 */
export function orderedMonthly(monthly: ReadonlyArray<AbsenceMonth> | null | undefined): AbsenceMonth[] {
  return [...(monthly ?? [])].sort((a, b) => {
    const keyA = String(a?.month ?? '');
    const keyB = String(b?.month ?? '');
    return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
  });
}

/**
 * Attendance percentage for display: pass-through 0-100, defensive fraction
 * (0-1) normalized, null/invalid → null ("no data").
 */
export function monthRateDisplay(rate: number | null | undefined): number | null {
  if (rate === null || rate === undefined) return null;
  const value = Number(rate);
  if (!Number.isFinite(value)) return null;
  if (value > 0 && value <= 1) return Math.round(value * 100);
  return Math.round(Math.max(0, Math.min(100, value)));
}

/** Total marked sessions in a monthly bucket (drives the bar chart scale). */
export function monthTotal(bucket: Pick<AbsenceMonth, 'present' | 'late' | 'absent' | 'excused'>): number {
  return (
    Number(bucket?.present ?? 0) +
    Number(bucket?.late ?? 0) +
    Number(bucket?.absent ?? 0) +
    Number(bucket?.excused ?? 0)
  );
}

const ATTENDANCE_STATUS_TONES: Record<string, PillTone> = {
  PRESENT: 'ok',
  LATE: 'warn',
  ABSENT: 'danger',
  EXCUSED: 'info',
};

/** Color tone for an attendance-record status chip; unknown values stay neutral. */
export function attendanceStatusTone(status: string | null | undefined): PillTone {
  const key = String(status ?? '').trim().toUpperCase();
  return ATTENDANCE_STATUS_TONES[key] ?? 'neutral';
}

const ATTENDANCE_STATUS_KEYS: Record<string, TranslationKey> = {
  PRESENT: 'absences.status.PRESENT',
  LATE: 'absences.status.LATE',
  ABSENT: 'absences.status.ABSENT',
  EXCUSED: 'absences.status.EXCUSED',
};

/** Localized label key for an attendance status; null falls back to the raw code. */
export function attendanceStatusKey(status: string | null | undefined): TranslationKey | null {
  const key = String(status ?? '').trim().toUpperCase();
  return ATTENDANCE_STATUS_KEYS[key] ?? null;
}

const APPROVAL_STATUS_TONES: Record<string, PillTone> = {
  NOT_REQUIRED: 'neutral',
  PENDING: 'warn',
  APPROVED: 'ok',
  REJECTED: 'danger',
};

/** Color tone for an absence-approval chip; unknown values stay neutral. */
export function approvalStatusTone(status: string | null | undefined): PillTone {
  const key = String(status ?? '').trim().toUpperCase();
  return APPROVAL_STATUS_TONES[key] ?? 'neutral';
}

const APPROVAL_STATUS_KEYS: Record<string, TranslationKey> = {
  NOT_REQUIRED: 'absences.approval.NOT_REQUIRED',
  PENDING: 'absences.approval.PENDING',
  APPROVED: 'absences.approval.APPROVED',
  REJECTED: 'absences.approval.REJECTED',
};

/** Localized label key for an approval status; null falls back to the raw code. */
export function approvalStatusKey(status: string | null | undefined): TranslationKey | null {
  const key = String(status ?? '').trim().toUpperCase();
  return APPROVAL_STATUS_KEYS[key] ?? null;
}

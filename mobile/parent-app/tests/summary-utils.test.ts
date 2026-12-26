/**
 * Summary data-shaping helpers: attendance formatting, money formatting,
 * assignment status mapping, grade percentages, dates and localized text.
 */
import {
  assignmentStatus,
  attendancePercent,
  formatDate,
  formatDateTime,
  formatMoney,
  gradeTypeKey,
  initialsOf,
  localizedText,
  percentScore,
} from '@/lib/summary-utils';

describe('attendancePercent', () => {
  it('passes through 0-100 percentages (rounding halves)', () => {
    expect(attendancePercent(100)).toBe(100);
    expect(attendancePercent(90)).toBe(90);
    expect(attendancePercent(90.9)).toBe(91);
    expect(attendancePercent(0)).toBe(0);
  });

  it('normalizes defensive fractions (0-1) to percentages', () => {
    expect(attendancePercent(0.96)).toBe(96);
    expect(attendancePercent(1)).toBe(100);
  });

  it('clamps out-of-range values', () => {
    expect(attendancePercent(150)).toBe(100);
    expect(attendancePercent(-5)).toBe(0);
  });

  it('returns null for null or non-numeric input (no attendance data)', () => {
    expect(attendancePercent(null)).toBeNull();
    expect(attendancePercent(undefined)).toBeNull();
    expect(attendancePercent(Number.NaN)).toBeNull();
  });
});

describe('formatMoney', () => {
  it('groups thousands and drops trailing zeros for integers', () => {
    expect(formatMoney(0)).toBe('0');
    expect(formatMoney(999)).toBe('999');
    expect(formatMoney(1250)).toBe('1,250');
    expect(formatMoney(1234567)).toBe('1,234,567');
  });

  it('keeps up to two decimals', () => {
    expect(formatMoney(1250.5)).toBe('1,250.50');
    expect(formatMoney(1234567.89)).toBe('1,234,567.89');
    expect(formatMoney(10.004)).toBe('10'); // rounds to 10.00 → integer display
  });

  it('handles null and negatives', () => {
    expect(formatMoney(null)).toBe('0');
    expect(formatMoney(undefined)).toBe('0');
    expect(formatMoney(-1250)).toBe('-1,250');
  });

  it('treats non-finite input as zero', () => {
    expect(formatMoney(Number.NaN)).toBe('0');
  });
});

describe('assignmentStatus', () => {
  it('maps a missing submission to not_submitted', () => {
    expect(assignmentStatus(null)).toBe('not_submitted');
    expect(assignmentStatus(undefined)).toBe('not_submitted');
  });

  it('maps PENDING/empty status to not_submitted', () => {
    expect(assignmentStatus({ status: 'PENDING', score: null })).toBe('not_submitted');
    expect(assignmentStatus({ status: '', score: null })).toBe('not_submitted');
    expect(assignmentStatus({ status: null, score: null })).toBe('not_submitted');
  });

  it('maps SUBMITTED (and unknown truthy statuses) to submitted', () => {
    expect(assignmentStatus({ status: 'SUBMITTED', score: null })).toBe('submitted');
    expect(assignmentStatus({ status: 'LATE', score: null })).toBe('submitted');
  });

  it('maps GRADED or a numeric score to graded (score wins)', () => {
    expect(assignmentStatus({ status: 'GRADED', score: null })).toBe('graded');
    expect(assignmentStatus({ status: 'SUBMITTED', score: 45 })).toBe('graded');
    expect(assignmentStatus({ status: 'GRADED', score: 0 })).toBe('graded');
  });
});

describe('percentScore', () => {
  it('computes rounded percentages', () => {
    expect(percentScore(45, 50)).toBe(90);
    expect(percentScore(60, 100)).toBe(60);
    expect(percentScore(18, 20)).toBe(90);
    expect(percentScore(0, 100)).toBe(0);
  });

  it('returns null for invalid maxScore', () => {
    expect(percentScore(10, 0)).toBeNull();
    expect(percentScore(10, null)).toBeNull();
    expect(percentScore(null, 100)).toBeNull();
  });
});

describe('gradeTypeKey', () => {
  it('maps known grade type codes (case-insensitive)', () => {
    expect(gradeTypeKey('QUIZ')).toBe('grade.type.QUIZ');
    expect(gradeTypeKey('quiz')).toBe('grade.type.QUIZ');
    expect(gradeTypeKey('MIDTERM')).toBe('grade.type.MIDTERM');
    expect(gradeTypeKey('PARTICIPATION')).toBe('grade.type.PARTICIPATION');
    expect(gradeTypeKey('ASSIGNMENT')).toBe('grade.type.ASSIGNMENT');
  });

  it('returns null for unknown or missing types', () => {
    expect(gradeTypeKey('ORAL')).toBeNull();
    expect(gradeTypeKey('')).toBeNull();
    expect(gradeTypeKey(null)).toBeNull();
  });
});

describe('formatDate / formatDateTime', () => {
  // Built from LOCAL components so the expectation is timezone-independent.
  const localIso = new Date(2026, 11, 26, 8, 5).toISOString();

  it('formats dates as "d MMM yyyy" in English', () => {
    expect(formatDate(localIso, 'en')).toBe('26 Dec 2026');
  });

  it('formats dates as "d MMM yyyy" in Arabic', () => {
    expect(formatDate(localIso, 'ar')).toBe('26 ديسمبر 2026');
  });

  it('formats date-times with zero-padded 24h time', () => {
    expect(formatDateTime(localIso, 'en')).toBe('26 Dec 2026 · 08:05');
  });

  it('echoes invalid strings and empty input instead of throwing', () => {
    expect(formatDate('not-a-date', 'en')).toBe('not-a-date');
    expect(formatDate(null, 'en')).toBe('');
    expect(formatDateTime(null, 'ar')).toBe('');
  });
});

describe('localizedText', () => {
  it('prefers the Arabic field for the ar locale with EN fallback', () => {
    expect(localizedText('Omar Ali', 'عمر علي', 'ar')).toBe('عمر علي');
    expect(localizedText('Omar Ali', null, 'ar')).toBe('Omar Ali');
  });

  it('prefers the English field for the en locale with AR fallback', () => {
    expect(localizedText('Omar Ali', 'عمر علي', 'en')).toBe('Omar Ali');
    expect(localizedText(null, 'عمر علي', 'en')).toBe('عمر علي');
  });

  it('ignores whitespace-only values', () => {
    expect(localizedText('  ', 'عمر', 'en')).toBe('عمر');
    expect(localizedText('Omar', '   ', 'en')).toBe('Omar');
  });
});

describe('initialsOf', () => {
  it('takes the first letters of the first two words', () => {
    expect(initialsOf('Omar Ali')).toBe('OA');
    expect(initialsOf('Sara Ahmed Faris')).toBe('SA');
  });

  it('works for Arabic names and single words', () => {
    expect(initialsOf('عمر علي')).toBe('عع');
    expect(initialsOf('Omar')).toBe('O');
  });

  it('falls back to ? for empty input', () => {
    expect(initialsOf('')).toBe('?');
    expect(initialsOf(null)).toBe('?');
    expect(initialsOf('   ')).toBe('?');
  });
});

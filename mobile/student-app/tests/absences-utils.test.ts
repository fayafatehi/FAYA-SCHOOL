/**
 * Absences shaping helpers: month bucket ordering, localized month labels,
 * null-rate handling ("no data"), status/approval color mapping — plus the
 * payload normalizer (STUDENT self-view shape).
 */
import {
  approvalStatusKey,
  approvalStatusTone,
  attendanceStatusKey,
  attendanceStatusTone,
  monthLabel,
  monthRateDisplay,
  monthTotal,
  orderedMonthly,
} from '@/lib/absences-utils';
import { normalizeAbsences } from '@/lib/normalize';
import type { AbsenceMonth } from '@/lib/types';

function bucket(month: string, counts: Partial<Omit<AbsenceMonth, 'month'>> = {}): AbsenceMonth {
  return {
    month,
    present: counts.present ?? 0,
    late: counts.late ?? 0,
    absent: counts.absent ?? 0,
    excused: counts.excused ?? 0,
    rate: counts.rate ?? null,
  };
}

describe('orderedMonthly (display order)', () => {
  it('returns buckets oldest → newest (API ships ascending; defensive sort)', () => {
    const input = [bucket('2026-12'), bucket('2026-10'), bucket('2026-11')];
    expect(orderedMonthly(input).map((m) => m.month)).toEqual(['2026-10', '2026-11', '2026-12']);
  });

  it('keeps an already-ordered list unchanged (including zero-filled months)', () => {
    const input = [bucket('2025-01'), bucket('2025-02')];
    expect(orderedMonthly(input).map((m) => m.month)).toEqual(['2025-01', '2025-02']);
  });

  it('handles null/undefined and crosses year boundaries correctly', () => {
    expect(orderedMonthly(null)).toEqual([]);
    const input = [bucket('2026-01'), bucket('2025-12')];
    expect(orderedMonthly(input).map((m) => m.month)).toEqual(['2025-12', '2026-01']);
  });
});

describe('monthLabel', () => {
  it('renders localized month names in English and Arabic', () => {
    expect(monthLabel('2026-03', 'en')).toBe('Mar 2026');
    expect(monthLabel('2026-03', 'ar')).toBe('مارس 2026');
  });

  it('echoes malformed keys instead of throwing', () => {
    expect(monthLabel('not-a-month', 'en')).toBe('not-a-month');
    expect(monthLabel(null, 'en')).toBe('');
    expect(monthLabel('2026-13', 'en')).toBe('2026-13'); // month index out of range
  });
});

describe('monthRateDisplay (null handling)', () => {
  it('returns null for null/invalid rates → UI shows "no data"', () => {
    expect(monthRateDisplay(null)).toBeNull();
    expect(monthRateDisplay(undefined)).toBeNull();
    expect(monthRateDisplay(Number.NaN)).toBeNull();
  });

  it('passes through 0-100 percentages and normalizes defensive fractions', () => {
    expect(monthRateDisplay(100)).toBe(100);
    expect(monthRateDisplay(97.5)).toBe(98);
    expect(monthRateDisplay(0.95)).toBe(95);
  });

  it('clamps out-of-range values', () => {
    expect(monthRateDisplay(150)).toBe(100);
    expect(monthRateDisplay(-4)).toBe(0);
  });
});

describe('monthTotal', () => {
  it('sums the four attendance counts', () => {
    expect(
      monthTotal({ present: 9, late: 2, absent: 1, excused: 1 }),
    ).toBe(13);
    expect(monthTotal(bucket('2026-12'))).toBe(0);
  });
});

describe('attendance status color mapping', () => {
  it('maps the four statuses (PRESENT/LATE/ABSENT/EXCUSED) to tones', () => {
    expect(attendanceStatusTone('PRESENT')).toBe('ok');
    expect(attendanceStatusTone('LATE')).toBe('warn');
    expect(attendanceStatusTone('ABSENT')).toBe('danger');
    expect(attendanceStatusTone('EXCUSED')).toBe('info');
  });

  it('maps the same statuses to dictionary keys', () => {
    expect(attendanceStatusKey('PRESENT')).toBe('absences.status.PRESENT');
    expect(attendanceStatusKey('LATE')).toBe('absences.status.LATE');
    expect(attendanceStatusKey('ABSENT')).toBe('absences.status.ABSENT');
    expect(attendanceStatusKey('EXCUSED')).toBe('absences.status.EXCUSED');
    expect(attendanceStatusKey('other')).toBeNull();
  });

  it('is case-insensitive with neutral fallback', () => {
    expect(attendanceStatusTone('late')).toBe('warn');
    expect(attendanceStatusTone('UNKNOWN')).toBe('neutral');
    expect(attendanceStatusTone(null)).toBe('neutral');
  });
});

describe('approval status color mapping', () => {
  it('maps the approval statuses to tones', () => {
    expect(approvalStatusTone('NOT_REQUIRED')).toBe('neutral');
    expect(approvalStatusTone('PENDING')).toBe('warn');
    expect(approvalStatusTone('APPROVED')).toBe('ok');
    expect(approvalStatusTone('REJECTED')).toBe('danger');
  });

  it('maps the approval statuses to dictionary keys', () => {
    expect(approvalStatusKey('NOT_REQUIRED')).toBe('absences.approval.NOT_REQUIRED');
    expect(approvalStatusKey('PENDING')).toBe('absences.approval.PENDING');
    expect(approvalStatusKey('APPROVED')).toBe('absences.approval.APPROVED');
    expect(approvalStatusKey('REJECTED')).toBe('absences.approval.REJECTED');
    expect(approvalStatusKey('WEIRD')).toBeNull();
    expect(approvalStatusTone('WEIRD')).toBe('neutral');
  });
});

describe('normalizeAbsences (student self-view payload shaping)', () => {
  it('shapes the live API payload (student + monthly + records)', () => {
    const payload = normalizeAbsences({
      student: {
        studentId: 's1',
        fullName: 'Omar Ali',
        fullNameAr: 'عمر علي',
        studentNo: 'FAYA-STU-0001',
      },
      monthly: [
        { month: '2026-10', present: 0, late: 0, absent: 0, excused: 0, rate: null },
        { month: '2026-12', present: 9, late: 2, absent: 0, excused: 0, rate: 100 },
      ],
      records: [
        {
          date: '2026-12-23T08:00:00.000Z',
          status: 'LATE',
          minutesLate: 12,
          absenceReason: null,
          approvalStatus: 'NOT_REQUIRED',
        },
      ],
    });
    expect(payload.student.studentNo).toBe('FAYA-STU-0001');
    expect(payload.monthly).toHaveLength(2);
    expect(payload.monthly[0].rate).toBeNull(); // zero-filled month keeps null rate
    expect(payload.monthly[1].rate).toBe(100);
    expect(payload.records[0].minutesLate).toBe(12);
  });

  it('keeps null minutesLate / absenceReason and defaults missing status to empty', () => {
    const payload = normalizeAbsences({
      student: { studentId: 's1', fullName: 'x', studentNo: 'n' },
      monthly: [],
      records: [{ date: null, status: 'ABSENT', minutesLate: null, absenceReason: 'Fever' }],
    });
    const record = payload.records[0];
    expect(record.date).toBeNull();
    expect(record.minutesLate).toBeNull();
    expect(record.absenceReason).toBe('Fever');
    expect(record.approvalStatus).toBeNull();
  });

  it('does not crash on garbage payloads', () => {
    const payload = normalizeAbsences(undefined);
    expect(payload.monthly).toEqual([]);
    expect(payload.records).toEqual([]);
    expect(payload.student.fullName).toBe('');
  });
});

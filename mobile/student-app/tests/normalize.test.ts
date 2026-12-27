/**
 * Student summary shaping (normalizeStudentSummary): live STUDENT payload →
 * strict types. Covers the identity header fields, classRoom ref, attendance
 * null handling ("no data" — never 0%), assignment status mapping incl. the
 * unknown-type fallback, grade fraction formatting inputs and defensive
 * garbage handling.
 */
import { normalizeStudentSummary } from '@/lib/normalize';
import { assignmentStatus, attendancePercent, percentScore, gradeTypeKey } from '@/lib/summary-utils';

const LIVE_PAYLOAD = {
  role: 'STUDENT',
  student: { fullName: 'Omar Ali', fullNameAr: 'عمر علي', studentNo: 'FAYA-STU-0001' },
  classRoom: { id: 'cls-1', name: 'Grade 1 - A', nameAr: 'الصف 1 - أ' },
  unreadMessages: 1,
  unreadNotifications: 2,
  attendanceRate: 100,
  upcomingAssignments: [
    {
      id: 'a1',
      title: 'Arabic worksheet 5',
      titleAr: 'ورقة عمل اللغة العربية',
      dueDate: '2026-12-31T09:00:00.000Z',
      maxScore: 100,
      subject: { name: 'Arabic', nameAr: 'اللغة العربية' },
      mySubmission: { status: 'GRADED', submittedAt: '2026-12-22T08:00:00.000Z', score: 66 },
    },
    {
      id: 'a2',
      title: 'English worksheet 2',
      titleAr: null,
      dueDate: '2027-01-02T09:00:00.000Z',
      maxScore: 100,
      subject: { name: 'English', nameAr: 'English' },
      mySubmission: null,
    },
  ],
  upcomingExams: [
    {
      id: 'e1',
      title: 'Arabic Quiz 2',
      titleAr: 'اختبار اللغة العربية ٢',
      type: 'QUIZ',
      examDate: '2026-12-28T09:00:00.000Z',
      durationMin: 45,
      totalScore: 100,
      subject: { name: 'Arabic', nameAr: 'اللغة العربية' },
    },
  ],
  recentGrades: [
    {
      id: 'g1',
      type: 'MIDTERM',
      score: 88,
      maxScore: 100,
      createdAt: '2026-12-20T10:00:00.000Z',
      subject: { name: 'Math', nameAr: 'الرياضيات' },
    },
  ],
};

describe('normalizeStudentSummary (live payload shape)', () => {
  const summary = normalizeStudentSummary(LIVE_PAYLOAD);

  it('shapes the student identity header fields', () => {
    expect(summary.student).toEqual({
      fullName: 'Omar Ali',
      fullNameAr: 'عمر علي',
      studentNo: 'FAYA-STU-0001',
    });
    expect(summary.role).toBe('STUDENT');
  });

  it('shapes the classRoom ref', () => {
    expect(summary.classRoom).toEqual({ id: 'cls-1', name: 'Grade 1 - A', nameAr: 'الصف 1 - أ' });
  });

  it('keeps unread badge counters', () => {
    expect(summary.unreadMessages).toBe(1);
    expect(summary.unreadNotifications).toBe(2);
  });

  it('normalizes assignments including maxScore and the self submission', () => {
    expect(summary.upcomingAssignments).toHaveLength(2);
    const first = summary.upcomingAssignments[0];
    expect(first.maxScore).toBe(100);
    expect(first.mySubmission).toEqual({
      studentId: null,
      status: 'GRADED',
      submittedAt: '2026-12-22T08:00:00.000Z',
      score: 66,
    });
    expect(summary.upcomingAssignments[1].mySubmission).toBeNull();
  });

  it('normalizes upcomingExams (normalized for a later batch, not rendered yet)', () => {
    expect(summary.upcomingExams).toHaveLength(1);
    expect(summary.upcomingExams[0]).toMatchObject({ type: 'QUIZ', durationMin: 45, totalScore: 100 });
  });

  it('normalizes recent grades', () => {
    expect(summary.recentGrades[0]).toEqual({
      id: 'g1',
      type: 'MIDTERM',
      score: 88,
      maxScore: 100,
      createdAt: '2026-12-20T10:00:00.000Z',
      subject: { name: 'Math', nameAr: 'الرياضيات' },
    });
  });
});

describe('attendance null handling (no data, never 0%)', () => {
  it('maps a null attendanceRate to null through the normalizer and helper', () => {
    const summary = normalizeStudentSummary({ ...LIVE_PAYLOAD, attendanceRate: null });
    expect(summary.attendanceRate).toBeNull();
    expect(attendancePercent(summary.attendanceRate)).toBeNull();
  });

  it('keeps numeric rates (and normalizes defensive fractions)', () => {
    expect(attendancePercent(normalizeStudentSummary(LIVE_PAYLOAD).attendanceRate)).toBe(100);
    expect(attendancePercent(0.96)).toBe(96);
    expect(attendancePercent(0)).toBe(0); // 0% is valid DATA, null is NOT
  });
});

describe('assignment status mapping (seed enum + fallbacks)', () => {
  it('maps the seeded submission statuses', () => {
    expect(assignmentStatus({ status: 'PENDING', score: null })).toBe('not_submitted');
    expect(assignmentStatus({ status: 'SUBMITTED', score: null })).toBe('submitted');
    expect(assignmentStatus({ status: 'GRADED', score: null })).toBe('graded');
    expect(assignmentStatus(null)).toBe('not_submitted');
  });

  it('a numeric score always wins (GRADED display state)', () => {
    expect(assignmentStatus({ status: 'SUBMITTED', score: 45 })).toBe('graded');
    expect(assignmentStatus({ status: 'GRADED', score: 0 })).toBe('graded');
  });

  it('unknown status strings fall back to submitted (not a crash)', () => {
    expect(assignmentStatus({ status: 'LATE', score: null })).toBe('submitted');
    expect(assignmentStatus({ status: 'WEIRD_STATUS', score: null })).toBe('submitted');
    expect(assignmentStatus({ status: '', score: null })).toBe('not_submitted');
  });
});

describe('grade fraction formatting inputs', () => {
  it('percentScore renders the score/maxScore fraction as a rounded percent', () => {
    expect(percentScore(88, 100)).toBe(88);
    expect(percentScore(45, 50)).toBe(90);
    expect(percentScore(0, 100)).toBe(0);
  });

  it('percentScore returns null for invalid maxScore (no division blowups)', () => {
    expect(percentScore(10, 0)).toBeNull();
    expect(percentScore(10, null)).toBeNull();
    expect(percentScore(null, 100)).toBeNull();
  });
});

describe('grade type mapping incl. unknown-type fallback', () => {
  it('maps the live type set (GRADE_TYPES + exam-derived)', () => {
    for (const type of ['QUIZ', 'TEST', 'HOMEWORK', 'PARTICIPATION', 'PROJECT', 'ASSIGNMENT', 'MIDTERM', 'FINAL']) {
      expect(gradeTypeKey(type)).toBe(`grade.type.${type}`);
      expect(gradeTypeKey(type.toLowerCase())).toBe(`grade.type.${type}`);
    }
  });

  it('returns null for unknown types so the UI can echo the raw code', () => {
    expect(gradeTypeKey('ORAL')).toBeNull();
    expect(gradeTypeKey('')).toBeNull();
    expect(gradeTypeKey(null)).toBeNull();
  });
});

describe('defensive shaping (no linked student / garbage payloads)', () => {
  it('student is null when the account has no student profile', () => {
    const summary = normalizeStudentSummary({
      role: 'STUDENT',
      student: null,
      classRoom: null,
      unreadMessages: 0,
      unreadNotifications: 0,
      attendanceRate: null,
      upcomingAssignments: [],
      recentGrades: [],
    });
    expect(summary.student).toBeNull();
    expect(summary.classRoom).toBeNull();
    expect(summary.upcomingAssignments).toEqual([]);
  });

  it('does not crash on garbage and defaults every list/count', () => {
    const summary = normalizeStudentSummary(undefined);
    expect(summary.student).toBeNull();
    expect(summary.role).toBe('');
    expect(summary.unreadMessages).toBe(0);
    expect(summary.unreadNotifications).toBe(0);
    expect(summary.attendanceRate).toBeNull();
    expect(summary.upcomingAssignments).toEqual([]);
    expect(summary.upcomingExams).toEqual([]);
    expect(summary.recentGrades).toEqual([]);
  });

  it('coerces string numbers and survives missing nested objects', () => {
    const summary = normalizeStudentSummary({
      student: { fullName: 'Omar', studentNo: 7 },
      unreadMessages: '3',
      attendanceRate: '92',
      upcomingAssignments: [{ id: 'x', title: 'T', maxScore: '50' }],
      recentGrades: [{ id: 'y', type: 'QUIZ', score: '9', maxScore: '10' }],
    });
    expect(summary.student?.studentNo).toBe('7');
    expect(summary.unreadMessages).toBe(3);
    expect(summary.attendanceRate).toBe(92);
    expect(summary.upcomingAssignments[0].maxScore).toBe(50);
    expect(summary.recentGrades[0].score).toBe(9);
    expect(summary.recentGrades[0].maxScore).toBe(10);
  });
});

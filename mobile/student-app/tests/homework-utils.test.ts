/**
 * Homework shaping tests (batch 2a): the locked badge contract (PENDING →
 * neutral, SUBMITTED → saffron, GRADED → teal, late → danger), overdue
 * indicators, score display detection, submission-exists detection, closed
 * assignment handling, and the live GET /assignments row normalization
 * (flat `teacherName` + own submission with content/fileUrl).
 */
jest.mock('@/lib/session-store', () => ({
  getSessionCookieAsync: jest.fn(async () => 'stored-session-token'),
  clearSessionCookie: jest.fn(),
}));

import { normalizeHomework } from '@/lib/normalize';
import {
  SUBMISSION_LABEL_KEYS,
  SUBMISSION_TONES,
  hasExistingSubmission,
  homeworkRowOverdue,
  isClosedAssignment,
  isLateSubmissionView,
  isOverdue,
  submissionViewStatus,
} from '@/lib/homework-utils';
import { submissionErrorText } from '@/lib/errors';
import { ApiError } from '@/lib/api-client';

const NOW = new Date('2026-12-24T12:00:00.000Z');

const LIVE_ROW = {
  id: 'a1',
  title: 'Arabic worksheet 5',
  titleAr: 'ورقة عمل اللغة العربية ٥',
  description: 'Solve pages 12-13 and write the answers.',
  dueDate: '2026-12-31T09:00:00.000Z',
  maxScore: 100,
  status: 'PUBLISHED',
  classRoom: { id: 'cls-1', name: 'Grade 1 - A', nameAr: 'الصف 1 - أ' },
  subject: { id: 'sub-1', name: 'Arabic', nameAr: 'اللغة العربية' },
  teacherName: 'Ahmad Nabil',
  submissionCount: 14,
  canManage: false,
  canGrade: false,
  mySubmission: {
    status: 'SUBMITTED',
    submittedAt: '2026-12-22T08:00:00.000Z',
    late: false,
    score: null,
    feedback: null,
    content: 'My answers…',
    fileUrl: null,
  },
};

describe('normalizeHomework (live STUDENT row shape)', () => {
  it('shapes the row with the flat teacherName and the own submission', () => {
    const item = normalizeHomework(LIVE_ROW);
    expect(item.id).toBe('a1');
    expect(item.maxScore).toBe(100);
    expect(item.status).toBe('PUBLISHED');
    expect(item.teacherName).toBe('Ahmad Nabil');
    expect(item.classRoom).toEqual({ id: 'cls-1', name: 'Grade 1 - A', nameAr: 'الصف 1 - أ' });
    expect(item.subject).toEqual({ name: 'Arabic', nameAr: 'اللغة العربية' });
    expect(item.mySubmission).toEqual({
      status: 'SUBMITTED',
      submittedAt: '2026-12-22T08:00:00.000Z',
      late: false,
      score: null,
      feedback: null,
      content: 'My answers…',
      fileUrl: null,
    });
  });

  it('defaults every field defensively on garbage (no crash)', () => {
    const item = normalizeHomework(undefined);
    expect(item.id).toBe('');
    expect(item.title).toBe('');
    expect(item.maxScore).toBe(0);
    expect(item.status).toBe('');
    expect(item.teacherName).toBeNull();
    expect(item.mySubmission).toBeNull();
  });

  it('coerces a non-boolean late flag to false', () => {
    const item = normalizeHomework({ ...LIVE_ROW, mySubmission: { ...LIVE_ROW.mySubmission, late: 'yes' } });
    expect(item.mySubmission?.late).toBe(false);
  });
});

describe('submissionViewStatus + locked badge contract', () => {
  it('maps the seeded submission statuses', () => {
    expect(submissionViewStatus(null)).toBe('not_submitted');
    expect(submissionViewStatus({ status: 'PENDING', score: null })).toBe('pending');
    expect(submissionViewStatus({ status: 'SUBMITTED', score: null })).toBe('submitted');
    expect(submissionViewStatus({ status: 'GRADED', score: null })).toBe('graded');
    expect(submissionViewStatus({ status: 'SUBMITTED', score: 45 })).toBe('graded');
    expect(submissionViewStatus({ status: '', score: null })).toBe('not_submitted');
    expect(submissionViewStatus({ status: 'WEIRD', score: null })).toBe('submitted');
  });

  it('locked tones: PENDING neutral · SUBMITTED saffron · GRADED teal · not-submitted danger', () => {
    expect(SUBMISSION_TONES.pending).toBe('neutral');
    expect(SUBMISSION_TONES.submitted).toBe('warn'); // saffron accent
    expect(SUBMISSION_TONES.graded).toBe('ok'); // teal-green success
    expect(SUBMISSION_TONES.not_submitted).toBe('danger');
  });

  it('labels reuse the overview dictionary keys', () => {
    expect(SUBMISSION_LABEL_KEYS.pending).toBe('overview.pending');
    expect(SUBMISSION_LABEL_KEYS.submitted).toBe('overview.submitted');
    expect(SUBMISSION_LABEL_KEYS.graded).toBe('overview.graded');
    expect(SUBMISSION_LABEL_KEYS.not_submitted).toBe('overview.notSubmitted');
  });
});

describe('overdue / late indicators', () => {
  it('isOverdue is true only for a parseable past due date', () => {
    expect(isOverdue('2026-12-01T00:00:00.000Z', NOW)).toBe(true);
    expect(isOverdue('2027-01-01T00:00:00.000Z', NOW)).toBe(false);
    expect(isOverdue(null, NOW)).toBe(false);
    expect(isOverdue('not-a-date', NOW)).toBe(false);
  });

  it('homeworkRowOverdue flags only outstanding work past its due date', () => {
    const pastDue = normalizeHomework({ ...LIVE_ROW, dueDate: '2026-12-01T00:00:00.000Z' });
    expect(homeworkRowOverdue({ ...pastDue, mySubmission: null }, NOW)).toBe(true);
    expect(homeworkRowOverdue(pastDue, NOW)).toBe(false); // already submitted
    const gradedPastDue = normalizeHomework({
      ...pastDue,
      mySubmission: { ...pastDue.mySubmission, status: 'GRADED', score: 90 },
    });
    expect(homeworkRowOverdue(gradedPastDue, NOW)).toBe(false);
  });

  it('isLateSubmissionView trusts only an explicit server-side late flag', () => {
    expect(isLateSubmissionView({ late: true } as never)).toBe(true);
    expect(isLateSubmissionView({ late: false } as never)).toBe(false);
    expect(isLateSubmissionView(null)).toBe(false);
    expect(isLateSubmissionView(undefined)).toBe(false);
  });
});

describe('closed assignment + submission-exists detection', () => {
  it('isClosedAssignment matches the CLOSED lifecycle status', () => {
    expect(isClosedAssignment({ status: 'CLOSED' })).toBe(true);
    expect(isClosedAssignment({ status: 'closed' })).toBe(true);
    expect(isClosedAssignment({ status: 'PUBLISHED' })).toBe(false);
    expect(isClosedAssignment({ status: '' })).toBe(false);
  });

  it('hasExistingSubmission detects a real prior submission (update flow)', () => {
    const submitted = normalizeHomework(LIVE_ROW);
    expect(hasExistingSubmission(submitted)).toBe(true);

    const graded = normalizeHomework({
      ...LIVE_ROW,
      mySubmission: { ...LIVE_ROW.mySubmission, status: 'GRADED', score: 77 },
    });
    expect(hasExistingSubmission(graded)).toBe(true);

    const empty = normalizeHomework({ ...LIVE_ROW, mySubmission: null });
    expect(hasExistingSubmission(empty)).toBe(false);

    // PENDING row with no material is not a usable prior submission.
    const pendingEmpty = normalizeHomework({
      ...LIVE_ROW,
      mySubmission: { ...LIVE_ROW.mySubmission, status: 'PENDING', content: null, fileUrl: null },
    });
    expect(hasExistingSubmission(pendingEmpty)).toBe(false);

    // PENDING row that carries content (graded → re-submitted) counts.
    const pendingWithContent = normalizeHomework({
      ...LIVE_ROW,
      mySubmission: { ...LIVE_ROW.mySubmission, status: 'PENDING' },
    });
    expect(hasExistingSubmission(pendingWithContent)).toBe(true);
  });
});

describe('submissionErrorText (inline 422/403 mapping, bilingual)', () => {
  const t = (key: string) => `#${key}`;

  it('maps the closed-assignment 422 to the closed note', () => {
    const error = new ApiError('VALIDATION_ERROR', 'Assignment is closed', 422);
    expect(submissionErrorText(error, t)).toBe('#homework.closedNote');
  });

  it('maps other validation failures to the localized submission failure', () => {
    const error = new ApiError('VALIDATION_ERROR', 'File exceeds the 10 MB limit', 422);
    expect(submissionErrorText(error, t)).toBe('#homework.error.submissionFailed');
    expect(submissionErrorText(new ApiError('FORBIDDEN', 'Nope', 403), t)).toBe(
      '#homework.error.submissionFailed',
    );
  });

  it('maps NOT_FOUND and generic codes through the shared renderers', () => {
    expect(submissionErrorText(new ApiError('NOT_FOUND', 'Assignment not found', 404), t)).toBe(
      '#homework.notFound',
    );
    expect(submissionErrorText(new ApiError('NETWORK_ERROR', 'down', 0), t)).toBe(
      '#common.error.network',
    );
    expect(submissionErrorText(new Error('boom'), t)).toBe('#common.error.unknown');
  });
});

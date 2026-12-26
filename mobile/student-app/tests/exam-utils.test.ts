/**
 * Exam shaping tests (batch 2b): countdown formatting, the attempt-window
 * mirror (examDate−15min, non-PUBLISHED and CLOSED cases), answer-progress
 * counting, save-payload filtering (ExamQuestion ids, trim, 5000-char cap),
 * the submit summarizer (GRADED vs SUBMITTED vs scored/late payloads), chip
 * mappings, question-type helpers and the live GET /exams* row normalization.
 */
import {
  ANSWER_MAX_CHARS,
  answerProgress,
  attemptStatusChip,
  buildSavePayload,
  examStatusChip,
  examTypeKey,
  formatRemaining,
  formatRemainingClock,
  isAttemptOpen,
  isTextAnswerQuestion,
  questionText,
  questionTypeKey,
  summarizeSubmitResult,
} from '@/lib/exam-utils';
import {
  normalizeExamAttempt,
  normalizeExamDetail,
  normalizeExamListItem,
  normalizeExamSubmitResult,
} from '@/lib/normalize';
import type { ExamQuestion } from '@/lib/types';

const NOW = new Date('2026-12-24T12:00:00.000Z');

const QUESTIONS: ExamQuestion[] = [
  { id: 'q1', type: 'MCQ', text: 'Pick one', textAr: 'اختر واحدًا', options: ['A', 'B'], points: 2 },
  { id: 'q2', type: 'TRUE_FALSE', text: 'True or false', textAr: null, options: ['True', 'False'], points: 1 },
  { id: 'q3', type: 'SHORT_ANSWER', text: 'Explain', textAr: 'اشرح', options: null, points: 5 },
];

describe('formatRemaining / formatRemainingClock', () => {
  it('splits seconds into h/m/s', () => {
    expect(formatRemaining(3725)).toEqual({ totalSeconds: 3725, hours: 1, minutes: 2, seconds: 5 });
    expect(formatRemaining(125)).toEqual({ totalSeconds: 125, hours: 0, minutes: 2, seconds: 5 });
    expect(formatRemaining(0)).toEqual({ totalSeconds: 0, hours: 0, minutes: 0, seconds: 0 });
  });

  it('clamps negative/invalid input to zero (server clock is authoritative)', () => {
    expect(formatRemaining(-5).totalSeconds).toBe(0);
    expect(formatRemaining(null).totalSeconds).toBe(0);
    expect(formatRemaining(undefined).totalSeconds).toBe(0);
    expect(formatRemaining(Number.NaN).totalSeconds).toBe(0);
  });

  it('renders hh:mm:ss only when hours exist, mm:ss otherwise', () => {
    expect(formatRemainingClock(3725)).toBe('1:02:05');
    expect(formatRemainingClock(125)).toBe('02:05');
    expect(formatRemainingClock(0)).toBe('00:00');
    expect(formatRemainingClock(-1)).toBe('00:00');
  });
});

describe('isAttemptOpen (examDate−15min window mirror)', () => {
  it('is closed before the window and reports opensAt', () => {
    const state = isAttemptOpen(
      { status: 'PUBLISHED', examDate: '2026-12-24T13:00:00.000Z' }, // 60 min ahead
      NOW,
    );
    expect(state.open).toBe(false);
    expect(state.opensAt).toEqual(new Date('2026-12-24T12:45:00.000Z'));
  });

  it('opens exactly at examDate−15min (boundary inclusive)', () => {
    const state = isAttemptOpen(
      { status: 'PUBLISHED', examDate: '2026-12-24T12:15:00.000Z' }, // opensAt === NOW
      NOW,
    );
    expect(state.open).toBe(true);
  });

  it('stays open after the exam date has passed', () => {
    const state = isAttemptOpen({ status: 'PUBLISHED', examDate: '2026-12-24T09:00:00.000Z' }, NOW);
    expect(state.open).toBe(true);
  });

  it('lets the server gate a PUBLISHED exam with a missing/invalid date', () => {
    expect(isAttemptOpen({ status: 'PUBLISHED', examDate: null }, NOW)).toEqual({
      open: true,
      opensAt: null,
    });
    expect(isAttemptOpen({ status: 'PUBLISHED', examDate: 'not-a-date' }, NOW)).toEqual({
      open: true,
      opensAt: null,
    });
  });

  it('never opens for SCHEDULED (with a computable opensAt hint)', () => {
    const state = isAttemptOpen({ status: 'SCHEDULED', examDate: '2026-12-24T13:00:00.000Z' }, NOW);
    expect(state.open).toBe(false);
    expect(state.opensAt).toEqual(new Date('2026-12-24T12:45:00.000Z'));
    expect(isAttemptOpen({ status: 'SCHEDULED', examDate: null }, NOW)).toEqual({
      open: false,
      opensAt: null,
    });
  });

  it('never opens for CLOSED (opensAt null — it will not open later)', () => {
    expect(isAttemptOpen({ status: 'CLOSED', examDate: '2026-12-24T13:00:00.000Z' }, NOW)).toEqual({
      open: false,
      opensAt: null,
    });
  });

  it('is case-insensitive on the status enum', () => {
    expect(isAttemptOpen({ status: 'published', examDate: '2026-12-24T13:00:00.000Z' }, NOW).open).toBe(false);
    expect(isAttemptOpen({ status: 'closed', examDate: null }, NOW).open).toBe(false);
  });
});

describe('answerProgress', () => {
  it('counts trimmed non-empty answers among the attempt questions only', () => {
    expect(answerProgress({ q1: 'A', q2: '   ', q9: 'orphan' }, QUESTIONS)).toEqual({
      answered: 1,
      total: 3,
      unanswered: 2,
    });
    expect(answerProgress({ q1: 'A', q2: 'True', q3: '  words  ' }, QUESTIONS)).toEqual({
      answered: 3,
      total: 3,
      unanswered: 0,
    });
  });

  it('handles empty books defensively', () => {
    expect(answerProgress({}, QUESTIONS)).toEqual({ answered: 0, total: 3, unanswered: 3 });
    expect(answerProgress({ q1: 'A' }, [])).toEqual({ answered: 0, total: 0, unanswered: 0 });
  });
});

describe('buildSavePayload', () => {
  it('keeps only valid question ids, trims values and keeps empties (M3: erasing must reach the server)', () => {
    expect(
      buildSavePayload({ q1: '  hello  ', q2: '', q3: 'dropped', orphan: 'x' }, ['q1', 'q2']),
    ).toEqual({ q1: 'hello', q2: '' });
  });

  it('caps values at the backend 5000-char limit', () => {
    const long = 'x'.repeat(ANSWER_MAX_CHARS + 10);
    const payload = buildSavePayload({ q1: long }, ['q1']);
    expect(payload.q1).toHaveLength(ANSWER_MAX_CHARS);
  });

  it('accepts a Set of valid ids and a null-ish book', () => {
    expect(buildSavePayload({ q1: 'a', q2: 'b' }, new Set(['q1']))).toEqual({ q1: 'a' });
    expect(buildSavePayload(null as never, ['q1'])).toEqual({ q1: '' });
  });
});

describe('summarizeSubmitResult', () => {
  it('marks a GRADED payload as graded with score/max/grade', () => {
    const summary = summarizeSubmitResult({
      submitted: true,
      attemptNo: 1,
      status: 'GRADED',
      objectiveScore: 85.5,
      objectiveMax: 90,
      manualMax: 0,
      score: 85.5,
      grade: 'A',
    });
    expect(summary.graded).toBe(true);
    expect(summary.headlineKey).toBe('examTake.successGradedTitle');
    expect(summary.detailKeys).toEqual([]);
    expect(summary.score).toBe(85.5);
    expect(summary.scoreMax).toBe(90);
    expect(summary.grade).toBe('A');
  });

  it('marks a SUBMITTED payload as awaiting teacher grading', () => {
    const summary = summarizeSubmitResult({
      submitted: true,
      attemptNo: 1,
      status: 'SUBMITTED',
      objectiveScore: 30,
      objectiveMax: 60,
      manualMax: 40,
      score: null,
      grade: null,
    });
    expect(summary.graded).toBe(false);
    expect(summary.headlineKey).toBe('examTake.successSubmittedTitle');
    expect(summary.detailKeys).toContain('examTake.manualGradingNote');
    expect(summary.score).toBeNull();
  });

  it('treats any numeric score as graded (late GRADED clamps included)', () => {
    const summary = summarizeSubmitResult({
      submitted: true,
      attemptNo: 2,
      status: '',
      objectiveScore: 10,
      objectiveMax: 10,
      manualMax: 0,
      score: 10,
      grade: null,
    });
    expect(summary.graded).toBe(true);
    expect(summary.score).toBe(10);
  });

  it('falls back to the submitted flow on a null payload', () => {
    expect(summarizeSubmitResult(null).graded).toBe(false);
    expect(summarizeSubmitResult(undefined).headlineKey).toBe('examTake.successSubmittedTitle');
  });
});

describe('question type helpers', () => {
  it('maps the known types to dictionary keys (case-insensitive)', () => {
    expect(questionTypeKey('MCQ')).toBe('examTake.type.MCQ');
    expect(questionTypeKey('true_false')).toBe('examTake.type.TRUE_FALSE');
    expect(questionTypeKey('SHORT_ANSWER')).toBe('examTake.type.SHORT_ANSWER');
    expect(questionTypeKey('ESSAY')).toBe('examTake.type.ESSAY');
    expect(questionTypeKey('MATCHING')).toBeNull();
    expect(questionTypeKey(null)).toBeNull();
  });

  it('renders MCQ and option-backed TRUE_FALSE as buttons, the rest as text', () => {
    expect(isTextAnswerQuestion({ type: 'MCQ', options: ['A'] })).toBe(false);
    expect(isTextAnswerQuestion({ type: 'TRUE_FALSE', options: ['True', 'False'] })).toBe(false);
    expect(isTextAnswerQuestion({ type: 'TRUE_FALSE', options: null })).toBe(true); // never stuck
    expect(isTextAnswerQuestion({ type: 'SHORT_ANSWER', options: null })).toBe(true);
    expect(isTextAnswerQuestion({ type: 'ESSAY', options: null })).toBe(true);
    expect(isTextAnswerQuestion({ type: 'MATCHING', options: null })).toBe(true);
  });

  it('picks textAr for the Arabic locale with fallback to text', () => {
    const question = { text: 'Pick one', textAr: 'اختر واحدًا' };
    expect(questionText(question, 'ar')).toBe('اختر واحدًا');
    expect(questionText(question, 'en')).toBe('Pick one');
    expect(questionText({ text: 'Only EN', textAr: null }, 'ar')).toBe('Only EN');
  });
});

describe('status/type chip mappings (locked contract)', () => {
  it('PUBLISHED teal · SCHEDULED saffron · CLOSED muted · unknown neutral', () => {
    expect(examStatusChip('PUBLISHED')).toEqual({ labelKey: 'exams.status.PUBLISHED', tone: 'info' });
    expect(examStatusChip('SCHEDULED')).toEqual({ labelKey: 'exams.status.SCHEDULED', tone: 'warn' });
    expect(examStatusChip('CLOSED')).toEqual({ labelKey: 'exams.status.CLOSED', tone: 'neutral' });
    expect(examStatusChip('WEIRD')).toEqual({ labelKey: null, tone: 'neutral' });
  });

  it('attempt rows: GRADED ok · SUBMITTED warn · IN_PROGRESS info', () => {
    expect(attemptStatusChip('GRADED').tone).toBe('ok');
    expect(attemptStatusChip('SUBMITTED').tone).toBe('warn');
    expect(attemptStatusChip('IN_PROGRESS').tone).toBe('info');
    expect(attemptStatusChip('').labelKey).toBeNull();
  });

  it('exam type keys cover the seeded enum', () => {
    expect(examTypeKey('QUIZ')).toBe('exams.type.QUIZ');
    expect(examTypeKey('MIDTERM')).toBe('exams.type.MIDTERM');
    expect(examTypeKey('FINAL')).toBe('exams.type.FINAL');
    expect(examTypeKey('PRACTICE')).toBe('exams.type.PRACTICE');
    expect(examTypeKey('OTHER')).toBeNull();
  });
});

describe('exam payload normalization (live shapes)', () => {
  it('normalizes the GET /exams row', () => {
    const item = normalizeExamListItem({
      id: 'e1',
      title: 'Math midterm',
      titleAr: 'امتحان الرياضيات',
      type: 'MIDTERM',
      examDate: '2026-12-25T09:00:00.000Z',
      durationMin: 60,
      totalScore: 20,
      status: 'PUBLISHED',
      classRoom: { id: 'cls-1', name: 'Grade 1 - A', nameAr: 'الصف 1 - أ' },
      subject: { id: 'sub-1', name: 'Math', nameAr: 'الرياضيات' },
    });
    expect(item).toMatchObject({ id: 'e1', type: 'MIDTERM', status: 'PUBLISHED', durationMin: 60 });
    expect(item.classRoom).toEqual({ id: 'cls-1', name: 'Grade 1 - A', nameAr: 'الصف 1 - أ' });
    expect(item.subject).toEqual({ name: 'Math', nameAr: 'الرياضيات' });
  });

  it('flattens the GET /exams/{id} envelope (exam + results + bestScore + activeAttempt)', () => {
    const detail = normalizeExamDetail({
      exam: {
        id: 'e1',
        title: 'Math midterm',
        titleAr: null,
        type: 'MIDTERM',
        examDate: '2026-12-25T09:00:00.000Z',
        durationMin: 60,
        totalScore: 20,
        status: 'PUBLISHED',
        shuffleQuestions: true,
        shuffleOptions: false,
        classRoom: { id: 'cls-1', name: 'Grade 1 - A', nameAr: null },
        subject: { id: 'sub-1', name: 'Math', nameAr: null },
        term: { id: 't1', name: 'Term 1' },
        questionCount: 12,
      },
      results: [
        {
          id: 'r1',
          attemptNo: 1,
          status: 'GRADED',
          score: 18,
          grade: 'A',
          published: true,
          startedAt: '2026-12-25T09:00:00.000Z',
          submittedAt: '2026-12-25T09:55:00.000Z',
        },
      ],
      bestScore: 18,
      activeAttempt: { attemptNo: 2, startedAt: '2026-12-26T09:00:00.000Z' },
    });
    expect(detail.id).toBe('e1');
    expect(detail.questionCount).toBe(12);
    expect(detail.shuffleQuestions).toBe(true);
    expect(detail.shuffleOptions).toBe(false);
    expect(detail.term).toEqual({ id: 't1', name: 'Term 1' });
    expect(detail.results).toHaveLength(1);
    expect(detail.results[0]).toMatchObject({ attemptNo: 1, status: 'GRADED', score: 18, published: true });
    expect(detail.bestScore).toBe(18);
    expect(detail.activeAttempt).toEqual({ attemptNo: 2, startedAt: '2026-12-26T09:00:00.000Z' });
  });

  it('normalizes the attempt payload and never invents questions', () => {
    const attempt = normalizeExamAttempt({
      active: true,
      attemptNo: 2,
      startedAt: '2026-12-26T09:00:00.000Z',
      remainingSeconds: 3599,
      serverTime: '2026-12-26T09:00:01.000Z',
      durationMin: 60,
      questions: [
        {
          id: 'qq1',
          type: 'MCQ',
          text: 'Pick one',
          textAr: 'اختر واحدًا',
          options: ['A', 'B', 42],
          points: 2,
        },
        { id: 'qq2', type: 'SHORT_ANSWER', text: 'Explain', textAr: null, options: null, points: 5 },
      ],
      answers: { qq1: 'A', qq2: 7, dropped: null },
    });
    expect(attempt.active).toBe(true);
    expect(attempt.remainingSeconds).toBe(3599);
    expect(attempt.questions[0].options).toEqual(['A', 'B', '42']); // numbers coerce like asString
    expect(attempt.answers).toEqual({ qq1: 'A', qq2: '7' });
  });

  it('normalizes { active:false } and garbage defensively', () => {
    const inactive = normalizeExamAttempt({ active: false });
    expect(inactive.active).toBe(false);
    expect(inactive.questions).toEqual([]);
    expect(inactive.remainingSeconds).toBe(0);
    const garbage = normalizeExamListItem(undefined);
    expect(garbage.id).toBe('');
    expect(garbage.totalScore).toBeNull();
    const noAttempt = normalizeExamDetail({ exam: { id: 'e1' } });
    expect(noAttempt.activeAttempt).toBeNull();
    expect(noAttempt.results).toEqual([]);
    expect(noAttempt.bestScore).toBeNull();
  });

  it('normalizes the submit result with nullable scores', () => {
    const graded = normalizeExamSubmitResult({
      submitted: true,
      attemptNo: 1,
      status: 'GRADED',
      objectiveScore: 9,
      objectiveMax: 10,
      manualMax: 0,
      score: 9,
      grade: 'B',
    });
    expect(graded).toMatchObject({ submitted: true, status: 'GRADED', score: 9, grade: 'B' });
    const awaiting = normalizeExamSubmitResult({
      submitted: true,
      attemptNo: 1,
      status: 'SUBMITTED',
      objectiveScore: 9,
      objectiveMax: 10,
      manualMax: 10,
      score: null,
      grade: null,
    });
    expect(awaiting.score).toBeNull();
    expect(awaiting.manualMax).toBe(10);
  });
});

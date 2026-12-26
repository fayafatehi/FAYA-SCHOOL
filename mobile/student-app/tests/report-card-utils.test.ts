/**
 * Report-card tests (batch 2b): normalization of GET /api/v1/report-cards
 * rows with safe number/null handling (empty envelope, garbage, null
 * averages), the letter-badge tone contract, subject-line ordering and the
 * average display rounding.
 */
import {
  averageDisplay,
  letterBadgeColor,
  normalizeReportCard,
  normalizeReportCardLine,
  normalizeReportCards,
  sortLines,
} from '@/lib/report-card-utils';

const LIVE_CARD = {
  id: 'rc1',
  term: { id: 't1', name: 'Term 1' },
  totalScore: 980,
  average: 87.5,
  rank: 3,
  gpa: 3.75,
  letter: 'A',
  comment: 'Excellent progress this term.',
  publishedAt: '2026-12-20T08:00:00.000Z',
  lines: [
    {
      classSubjectId: 'cs2',
      subject: { id: 'sub-2', name: 'Math', nameAr: 'الرياضيات' },
      recordCount: 6,
      weighted: false,
      average: 92,
      letter: 'A',
    },
    {
      classSubjectId: 'cs1',
      subject: { id: 'sub-1', name: 'Arabic', nameAr: 'اللغة العربية' },
      recordCount: 8,
      weighted: true,
      average: 84.25,
      letter: 'B',
    },
  ],
};

describe('normalizeReportCard (live STUDENT row shape)', () => {
  it('shapes the card with term, stats and lines', () => {
    const card = normalizeReportCard(LIVE_CARD);
    expect(card.id).toBe('rc1');
    expect(card.term).toEqual({ id: 't1', name: 'Term 1' });
    expect(card.totalScore).toBe(980);
    expect(card.average).toBe(87.5);
    expect(card.rank).toBe(3);
    expect(card.gpa).toBe(3.75);
    expect(card.letter).toBe('A');
    expect(card.publishedAt).toBe('2026-12-20T08:00:00.000Z');
    expect(card.lines).toHaveLength(2);
    expect(card.lines[0]).toEqual({
      classSubjectId: 'cs2',
      subject: { name: 'Math', nameAr: 'الرياضيات' },
      recordCount: 6,
      weighted: false,
      average: 92,
      letter: 'A',
    });
    expect(card.lines[1].weighted).toBe(true);
  });

  it('keeps nulls for unfilled stats and defaults gpa to 0', () => {
    const card = normalizeReportCard({ id: 'rc2', term: { id: 't2', name: 'Term 2' } });
    expect(card.totalScore).toBeNull();
    expect(card.average).toBeNull();
    expect(card.rank).toBeNull();
    expect(card.gpa).toBe(0);
    expect(card.letter).toBeNull();
    expect(card.comment).toBeNull();
    expect(card.publishedAt).toBeNull();
    expect(card.lines).toEqual([]);
  });

  it('defaults every field defensively on garbage (no crash)', () => {
    const card = normalizeReportCard(undefined);
    expect(card.id).toBe('');
    expect(card.term).toBeNull();
    expect(card.gpa).toBe(0);
    expect(card.lines).toEqual([]);
  });

  it('coerces non-boolean weighted flags to false and garbage averages to null', () => {
    const line = normalizeReportCardLine({
      classSubjectId: 'cs9',
      subject: null,
      recordCount: '3',
      weighted: 'yes',
      average: 'oops',
      letter: 42,
    });
    expect(line.recordCount).toBe(3);
    expect(line.weighted).toBe(false);
    expect(line.average).toBeNull();
    expect(line.letter).toBe('42');
    expect(line.subject).toBeNull();
  });

  it('accepts a raw array or an { items: [...] } envelope; garbage → []', () => {
    expect(normalizeReportCards({ items: [LIVE_CARD] })).toHaveLength(1);
    expect(normalizeReportCards([LIVE_CARD])).toHaveLength(1);
    expect(normalizeReportCards(null)).toEqual([]);
    expect(normalizeReportCards('nope')).toEqual([]);
    expect(normalizeReportCards({ items: 'nope' })).toEqual([]);
  });
});

describe('letterBadgeColor (locked badge contract)', () => {
  it('A green · B teal · C/D saffron · F danger · unknown neutral', () => {
    expect(letterBadgeColor('A')).toBe('ok');
    expect(letterBadgeColor('A-')).toBe('ok');
    expect(letterBadgeColor('b+')).toBe('info');
    expect(letterBadgeColor('C')).toBe('warn');
    expect(letterBadgeColor('D')).toBe('warn');
    expect(letterBadgeColor('F')).toBe('danger');
    expect(letterBadgeColor('Z')).toBe('neutral');
    expect(letterBadgeColor('')).toBe('neutral');
    expect(letterBadgeColor(null)).toBe('neutral');
    expect(letterBadgeColor(undefined)).toBe('neutral');
  });
});

describe('sortLines (subject breakdown ordering)', () => {
  it('sorts alphabetically by subject name with a stable id tie-break', () => {
    const lines = normalizeReportCards({ items: [LIVE_CARD] })[0].lines;
    const sorted = sortLines(lines);
    expect(sorted.map((line) => line.subject?.name)).toEqual(['Arabic', 'Math']);
  });

  it('ties break by classSubjectId so refreshes never jitter', () => {
    const tied = [
      { classSubjectId: 'b', subject: { name: 'Math', nameAr: null }, recordCount: 1, weighted: false, average: 90, letter: null },
      { classSubjectId: 'a', subject: { name: 'Math', nameAr: null }, recordCount: 2, weighted: false, average: 80, letter: null },
    ];
    expect(sortLines(tied).map((line) => line.classSubjectId)).toEqual(['a', 'b']);
  });

  it('handles null/undefined/empty defensively', () => {
    expect(sortLines(null)).toEqual([]);
    expect(sortLines(undefined)).toEqual([]);
    expect(sortLines([])).toEqual([]);
  });
});

describe('averageDisplay (safe percent rendering)', () => {
  it('rounds to one decimal and passes numbers through', () => {
    expect(averageDisplay(87.5)).toBe(87.5);
    expect(averageDisplay(87.44)).toBe(87.4);
    expect(averageDisplay(92)).toBe(92);
    expect(averageDisplay('72')).toBe(72);
  });

  it('returns null for null/invalid values (never a fake 0%)', () => {
    expect(averageDisplay(null)).toBeNull();
    expect(averageDisplay(undefined)).toBeNull();
    expect(averageDisplay('oops')).toBeNull();
  });
});

/**
 * Pure data-shaping helpers for the Report Cards screen (batch 2b):
 * normalization of GET /api/v1/report-cards rows with safe number/null
 * handling, letter-badge tones and subject-line ordering.
 * No react-native imports — this module is unit-tested with ts-jest.
 */
import { asArray, asNumber, asRecord, asString } from './normalize';
import type { PillTone } from './tone';
import type { ReportCard, ReportCardLine, SubjectRef, TermRef } from './types';

function normalizeSubjectRef(value: unknown): SubjectRef | null {
  const rec = asRecord(value);
  if (!rec) return null;
  return {
    name: asString(rec.name) ?? '',
    nameAr: asString(rec.nameAr),
  };
}

function normalizeTermRef(value: unknown): TermRef | null {
  const rec = asRecord(value);
  if (!rec) return null;
  return {
    id: asString(rec.id) ?? '',
    name: asString(rec.name) ?? '',
  };
}

export function normalizeReportCardLine(value: unknown): ReportCardLine {
  const rec = asRecord(value) ?? {};
  return {
    classSubjectId: asString(rec.classSubjectId) ?? '',
    subject: normalizeSubjectRef(rec.subject),
    recordCount: asNumber(rec.recordCount) ?? 0,
    weighted: rec.weighted === true,
    average: asNumber(rec.average),
    letter: asString(rec.letter),
  };
}

/**
 * Mirrors the STUDENT row of GET /api/v1/report-cards (published-only).
 * totalScore/average/rank/letter/comment/publishedAt stay null when the
 * school has not filled them; gpa defaults to 0 (always numeric).
 */
export function normalizeReportCard(value: unknown): ReportCard {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    term: normalizeTermRef(rec.term),
    totalScore: asNumber(rec.totalScore),
    average: asNumber(rec.average),
    rank: asNumber(rec.rank),
    gpa: asNumber(rec.gpa) ?? 0,
    letter: asString(rec.letter),
    comment: asString(rec.comment),
    publishedAt: asString(rec.publishedAt),
    lines: asArray(rec.lines).map(normalizeReportCardLine),
  };
}

/** Accepts the { items: [...] } envelope (or a raw array); garbage → []. */
export function normalizeReportCards(value: unknown): ReportCard[] {
  const rec = asRecord(value);
  const list = Array.isArray(value) ? value : rec && Array.isArray(rec.items) ? rec.items : [];
  return list.map(normalizeReportCard);
}

/** Letter badge tones: A green · B teal · C/D saffron · F danger · unknown neutral. */
export function letterBadgeColor(letter: string | null | undefined): PillTone {
  const value = String(letter ?? '').trim().toUpperCase();
  if (value.startsWith('A')) return 'ok';
  if (value.startsWith('B')) return 'info';
  if (value.startsWith('C') || value.startsWith('D')) return 'warn';
  if (value.startsWith('F')) return 'danger';
  return 'neutral';
}

/** Subject lines alphabetical by subject name (stable classSubjectId tie-break). */
export function sortLines(lines: ReadonlyArray<ReportCardLine> | null | undefined): ReportCardLine[] {
  return [...(lines ?? [])].sort((a, b) => {
    const nameA = String(a?.subject?.name ?? '');
    const nameB = String(b?.subject?.name ?? '');
    if (nameA !== nameB) return nameA < nameB ? -1 : nameA > nameB ? 1 : 0;
    const idA = String(a?.classSubjectId ?? '');
    const idB = String(b?.classSubjectId ?? '');
    return idA < idB ? -1 : idA > idB ? 1 : 0;
  });
}

/** Average percent for display: rounded to one decimal; null/invalid → null. */
export function averageDisplay(value: number | string | null | undefined): number | null {
  const num = asNumber(value);
  if (num === null) return null;
  return Math.round(num * 10) / 10;
}

/**
 * Pure data-shaping helpers for the Courses/Lessons screens (batch 2a).
 * No react-native imports — this module is unit-tested with ts-jest.
 */
import type { CourseDetail, LessonItem } from './types';

/**
 * Lessons in orderIndex order. The server already sorts (orderBy orderIndex
 * asc); this defends against any reshuffling and keeps a stable tie-break by
 * id so the list never jitters between refreshes.
 */
export function orderedLessons(lessons: ReadonlyArray<LessonItem> | null | undefined): LessonItem[] {
  return [...(lessons ?? [])].sort((a, b) => {
    const ai = Number(a?.orderIndex ?? 0);
    const bi = Number(b?.orderIndex ?? 0);
    if (ai !== bi) return ai - bi;
    const aid = String(a?.id ?? '');
    const bid = String(b?.id ?? '');
    return aid < bid ? -1 : aid > bid ? 1 : 0;
  });
}

/**
 * Course progress percent (0-100) from completed/total lesson counts.
 * Returns null when there are no lessons (nothing to render — never 0%,
 * mirroring the attendance "no data" convention).
 */
export function courseProgressPercent(done: number, total: number): number | null {
  const d = Number(done);
  const t = Number(total);
  if (!Number.isFinite(d) || !Number.isFinite(t) || t <= 0) return null;
  const clampedDone = Math.max(0, Math.min(d, t));
  return Math.round((clampedDone / t) * 100);
}

/**
 * Progress ratio for the ProgressBar primitive (0..1) from a CourseDetail;
 * null when the course has no lessons.
 */
export function courseProgressRatio(detail: CourseDetail | null | undefined): number | null {
  const lessons = detail?.lessons ?? [];
  const done = lessons.filter((lesson) => lesson.completed === true).length;
  const percent = courseProgressPercent(done, lessons.length);
  return percent === null ? null : percent / 100;
}

/** Counts completed lessons in a CourseDetail (STUDENT sessions ship flags). */
export function completedLessonCount(lessons: ReadonlyArray<LessonItem> | null | undefined): number {
  return (lessons ?? []).filter((lesson) => lesson.completed === true).length;
}

/**
 * Toggle mapping for the lesson completion button:
 * current state → the `completed` value to POST. Toggling a completed lesson
 * sends false (unmark); an incomplete one sends true.
 */
export function lessonToggleTarget(completed: boolean | null | undefined): boolean {
  return completed !== true;
}

/**
 * Video/material links are opened externally via Linking; only http(s) URLs
 * are offered a button (about:/file:/data: schemes would be dead ends).
 */
export function isHttpUrl(url: string | null | undefined): boolean {
  const value = (url ?? '').trim();
  if (value.length === 0) return false;
  return /^https?:\/\//i.test(value);
}

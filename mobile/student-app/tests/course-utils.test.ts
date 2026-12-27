/**
 * Course/lesson shaping tests (batch 2a): orderIndex ordering (with a stable
 * tie-break), progress percent math ("no data" when a course has no lessons),
 * the completion-toggle mapping, http(s) URL gating for external links, and
 * the live GET /courses + /courses/{id} row normalization.
 */
import { normalizeCourseDetail, normalizeCourseSummary } from '@/lib/normalize';
import {
  completedLessonCount,
  courseProgressPercent,
  courseProgressRatio,
  isHttpUrl,
  lessonToggleTarget,
  orderedLessons,
} from '@/lib/course-utils';
import type { CourseDetail, LessonItem } from '@/lib/types';

const LESSONS: LessonItem[] = [
  {
    id: 'l1',
    title: 'Introduction',
    titleAr: 'المقدمة',
    content: 'Welcome to the course…',
    videoUrl: 'https://cdn.example.com/l1.mp4',
    materialUrl: null,
    orderIndex: 0,
    completed: true,
  },
  {
    id: 'l3',
    title: 'Practice',
    titleAr: 'التدريب',
    content: null,
    videoUrl: null,
    materialUrl: 'https://cdn.example.com/l3.pdf',
    orderIndex: 10,
    completed: false,
  },
  {
    id: 'l2',
    title: 'Theory',
    titleAr: 'النظري',
    content: '…',
    videoUrl: null,
    materialUrl: null,
    orderIndex: 5,
    completed: false,
  },
];

const COURSE: CourseDetail = {
  id: 'c1',
  title: 'Math — Term 2',
  titleAr: 'الرياضيات — الفصل الثاني',
  description: 'Second-term course',
  status: 'PUBLISHED',
  classRoom: { id: 'cls-1', name: 'Grade 1 - A', nameAr: 'الصف 1 - أ' },
  subject: { name: 'Math', nameAr: 'الرياضيات' },
  teacherName: 'Sara Mostafa',
  lessons: LESSONS,
};

describe('orderedLessons (orderIndex ordering)', () => {
  it('sorts lessons ascending and keeps a stable id tie-break', () => {
    const shuffled = [LESSONS[1], LESSONS[2], LESSONS[0]];
    expect(orderedLessons(shuffled).map((l) => l.id)).toEqual(['l1', 'l2', 'l3']);
  });

  it('ties break by id so the list never jitters between refreshes', () => {
    const tied: LessonItem[] = [
      { ...LESSONS[0], id: 'b', orderIndex: 1, completed: false },
      { ...LESSONS[0], id: 'a', orderIndex: 1, completed: false },
    ];
    expect(orderedLessons(tied).map((l) => l.id)).toEqual(['a', 'b']);
  });

  it('handles null/undefined/garbage defensively', () => {
    expect(orderedLessons(null)).toEqual([]);
    expect(orderedLessons(undefined)).toEqual([]);
    expect(orderedLessons([])).toEqual([]);
  });
});

describe('courseProgressPercent (progress math)', () => {
  it('rounds completed/total to a 0-100 percent', () => {
    expect(courseProgressPercent(0, 4)).toBe(0);
    expect(courseProgressPercent(1, 3)).toBe(33);
    expect(courseProgressPercent(2, 3)).toBe(67);
    expect(courseProgressPercent(4, 4)).toBe(100);
    expect(courseProgressPercent(1.4, 2)).toBe(70); // defensive rounding
  });

  it('returns null for lesson-less courses (never a fake 0%)', () => {
    expect(courseProgressPercent(0, 0)).toBeNull();
    expect(courseProgressPercent(3, 0)).toBeNull();
    expect(courseProgressPercent(0, -2)).toBeNull();
  });

  it('clamps a runaway done count (defensive)', () => {
    expect(courseProgressPercent(9, 4)).toBe(100);
  });

  it('courseProgressRatio maps the detail payload to a 0..1 bar ratio', () => {
    expect(courseProgressRatio(COURSE)).toBe(0.33); // 1/3 → rounded percent 33 → ratio 0.33
    expect(courseProgressRatio({ ...COURSE, lessons: [] })).toBeNull();
    expect(courseProgressRatio(null)).toBeNull();
  });

  it('completedLessonCount counts explicit true flags only', () => {
    expect(completedLessonCount(LESSONS)).toBe(1);
    expect(
      completedLessonCount([
        { ...LESSONS[0], completed: true },
        { ...LESSONS[1], completed: false },
        { ...LESSONS[2], completed: null },
      ]),
    ).toBe(1);
    expect(completedLessonCount([])).toBe(0);
  });
});

describe('lessonToggleTarget (completion toggle mapping)', () => {
  it('incomplete → true, completed → false (toggle semantics)', () => {
    expect(lessonToggleTarget(false)).toBe(true);
    expect(lessonToggleTarget(true)).toBe(false);
    expect(lessonToggleTarget(null)).toBe(true);
    expect(lessonToggleTarget(undefined)).toBe(true);
  });
});

describe('isHttpUrl (external-link gating)', () => {
  it('only http(s) URLs get an open button', () => {
    expect(isHttpUrl('https://cdn.example.com/l1.mp4')).toBe(true);
    expect(isHttpUrl('http://example.com/x.pdf')).toBe(true);
    expect(isHttpUrl('HTTPS://EXAMPLE.COM')).toBe(true);
    expect(isHttpUrl('ftp://example.com/f.mp4')).toBe(false);
    expect(isHttpUrl('about:blank')).toBe(false);
    expect(isHttpUrl('data:text/plain;base64,AAAA')).toBe(false);
    expect(isHttpUrl('  ')).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
    expect(isHttpUrl(undefined)).toBe(false);
  });
});

describe('course payload normalization (live shapes)', () => {
  it('normalizes the GET /courses row (flat teacherName + lessonCount)', () => {
    const summary = normalizeCourseSummary({
      id: 'c1',
      title: 'Math — Term 2',
      titleAr: 'الرياضيات',
      description: 'Second-term course',
      status: 'PUBLISHED',
      classRoom: { id: 'cls-1', name: 'Grade 1 - A', nameAr: 'الصف 1 - أ' },
      subject: { id: 'sub-2', name: 'Math', nameAr: 'الرياضيات' },
      teacherName: 'Sara Mostafa',
      lessonCount: 12,
    });
    expect(summary).toMatchObject({ id: 'c1', teacherName: 'Sara Mostafa', lessonCount: 12 });
    expect(summary.classRoom).toEqual({ id: 'cls-1', name: 'Grade 1 - A', nameAr: 'الصف 1 - أ' });
  });

  it('keeps a null classRoom for school-wide courses', () => {
    const summary = normalizeCourseSummary({
      id: 'c2',
      title: 'School-wide course',
      status: 'PUBLISHED',
      classRoom: null,
      subject: { id: 's', name: 'Art', nameAr: 'فنون' },
      teacherName: null,
      lessonCount: 3,
    });
    expect(summary.classRoom).toBeNull();
    expect(summary.teacherName).toBeNull();
  });

  it('normalizes the GET /courses/{id} detail with lessons + completion flags', () => {
    const detail = normalizeCourseDetail({
      id: 'c1',
      title: 'Math — Term 2',
      titleAr: null,
      description: null,
      status: 'PUBLISHED',
      classRoom: { id: 'cls-1', name: 'Grade 1 - A', nameAr: 'الصف 1 - أ' },
      subject: { id: 'sub-2', name: 'Math', nameAr: 'الرياضيات' },
      teacherName: 'Sara Mostafa',
      lessons: [
        {
          id: 'l1',
          title: 'Introduction',
          titleAr: 'المقدمة',
          content: 'Welcome…',
          videoUrl: 'https://cdn.example.com/l1.mp4',
          materialUrl: null,
          orderIndex: 0,
          completed: false,
        },
        {
          id: 'l2',
          title: 'Theory',
          titleAr: null,
          content: null,
          videoUrl: null,
          materialUrl: null,
          orderIndex: 1,
          completed: true,
        },
      ],
    });
    expect(detail.lessons).toHaveLength(2);
    expect(detail.lessons[0]).toMatchObject({
      id: 'l1',
      content: 'Welcome…',
      completed: false,
      orderIndex: 0,
    });
    expect(detail.lessons[1].completed).toBe(true);
  });

  it('coerces non-boolean completed flags to null (non-student payloads)', () => {
    const detail = normalizeCourseDetail({
      id: 'c1',
      title: 'T',
      lessons: [{ id: 'l1', title: 'L', orderIndex: '2', completed: 'yes' }],
    });
    expect(detail.lessons[0].completed).toBeNull();
    expect(detail.lessons[0].orderIndex).toBe(2);
  });

  it('defaults every field defensively on garbage', () => {
    const summary = normalizeCourseSummary(undefined);
    expect(summary.id).toBe('');
    expect(summary.lessonCount).toBe(0);
    const detail = normalizeCourseDetail(null);
    expect(detail.lessons).toEqual([]);
    expect(detail.status).toBe('');
  });
});

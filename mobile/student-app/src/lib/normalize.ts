/**
 * Defensive normalizers: coerce arbitrary (possibly extended) API payloads
 * into the strict shapes declared in ./types.ts. Pure functions only.
 */
import type {
  AbsenceMonth,
  AbsenceRecord,
  AbsencesPayload,
  ActiveAttemptRef,
  ClassRoomRef,
  CourseDetail,
  CourseSummary,
  ExamAttempt,
  ExamDetail,
  ExamListItem,
  ExamQuestion,
  ExamResultRow,
  ExamSubmitResult,
  FayaProfile,
  HomeworkItem,
  HomeworkSubmissionView,
  LessonItem,
  MessageContact,
  MessageItem,
  NotificationItem,
  NotificationsPage,
  RecentGrade,
  StudentIdentity,
  StudentSummary,
  SubjectRef,
  SubmissionRef,
  TermRef,
  UpcomingAssignment,
  UpcomingExam,
} from './types';

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asString(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

export function asNumber(value: unknown): number | null {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(num) ? num : null;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Accepts a raw array, or an object holding the list under one of `keys`. */
export function extractList(data: unknown, keys: string[] = ['items', 'list', 'rows']): unknown[] {
  if (Array.isArray(data)) return data;
  const rec = asRecord(data);
  if (!rec) return [];
  for (const key of keys) {
    if (Array.isArray(rec[key])) return rec[key];
  }
  return [];
}

export function normalizeSubject(value: unknown): SubjectRef | null {
  const rec = asRecord(value);
  if (!rec) return null;
  return {
    name: asString(rec.name) ?? '',
    nameAr: asString(rec.nameAr),
  };
}

export function normalizeClassRoom(value: unknown, rec: Record<string, unknown>): ClassRoomRef | null {
  const nested = asRecord(value);
  if (nested) {
    return {
      id: asString(nested.id) ?? asString(rec.classRoomId) ?? '',
      name: asString(nested.name) ?? asString(rec.className) ?? '',
      nameAr: asString(nested.nameAr) ?? asString(rec.classNameAr),
    };
  }
  // Flat shape fallback: classRoomId / className / classNameAr.
  if (rec.classRoomId !== undefined || rec.className !== undefined) {
    return {
      id: asString(rec.classRoomId) ?? '',
      name: asString(rec.className) ?? '',
      nameAr: asString(rec.classNameAr),
    };
  }
  return null;
}

function normalizeSubmission(value: unknown): SubmissionRef | null {
  const rec = asRecord(value);
  if (!rec) return null;
  return {
    studentId: asString(rec.studentId),
    status: asString(rec.status),
    submittedAt: asString(rec.submittedAt),
    score: asNumber(rec.score),
  };
}

function normalizeAssignment(value: unknown): UpcomingAssignment {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    title: asString(rec.title) ?? '',
    titleAr: asString(rec.titleAr),
    dueDate: asString(rec.dueDate),
    maxScore: asNumber(rec.maxScore) ?? 0,
    subject: normalizeSubject(rec.subject),
    mySubmission: normalizeSubmission(rec.mySubmission),
  };
}

function normalizeExam(value: unknown): UpcomingExam {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    title: asString(rec.title) ?? '',
    titleAr: asString(rec.titleAr),
    type: asString(rec.type) ?? '',
    examDate: asString(rec.examDate),
    durationMin: asNumber(rec.durationMin),
    totalScore: asNumber(rec.totalScore),
    subject: normalizeSubject(rec.subject),
  };
}

function normalizeGrade(value: unknown): RecentGrade {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    type: asString(rec.type) ?? '',
    score: asNumber(rec.score) ?? 0,
    maxScore: asNumber(rec.maxScore) ?? 0,
    createdAt: asString(rec.createdAt),
    subject: normalizeSubject(rec.subject),
  };
}

function normalizeStudentIdentity(value: unknown): StudentIdentity | null {
  const rec = asRecord(value);
  if (!rec) return null;
  return {
    fullName: asString(rec.fullName) ?? '',
    fullNameAr: asString(rec.fullNameAr),
    studentNo: asString(rec.studentNo) ?? '',
  };
}

export function normalizeStudentSummary(value: unknown): StudentSummary {
  const rec = asRecord(value) ?? {};
  return {
    role: asString(rec.role) ?? '',
    student: normalizeStudentIdentity(rec.student),
    classRoom: normalizeClassRoom(rec.classRoom, rec),
    unreadMessages: asNumber(rec.unreadMessages) ?? 0,
    unreadNotifications: asNumber(rec.unreadNotifications) ?? 0,
    attendanceRate: asNumber(rec.attendanceRate),
    upcomingAssignments: asArray(rec.upcomingAssignments).map(normalizeAssignment),
    upcomingExams: asArray(rec.upcomingExams).map(normalizeExam),
    recentGrades: asArray(rec.recentGrades).map(normalizeGrade),
  };
}

export function normalizeNotification(value: unknown): NotificationItem {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    type: asString(rec.type) ?? '',
    title: asString(rec.title) ?? '',
    titleAr: asString(rec.titleAr),
    body: asString(rec.body) ?? '',
    bodyAr: asString(rec.bodyAr),
    link: asString(rec.link),
    readAt: asString(rec.readAt),
    createdAt: asString(rec.createdAt),
  };
}

export function normalizeNotificationsPage(value: unknown): NotificationsPage {
  const rec = asRecord(value) ?? {};
  const items = extractList(rec, ['items']);
  return {
    unreadCount: asNumber(rec.unreadCount) ?? items.filter((n) => asRecord(n)?.readAt == null).length,
    items: items.map(normalizeNotification),
  };
}

export function normalizeMessage(value: unknown): MessageItem {
  const rec = asRecord(value) ?? {};
  const sender = asRecord(rec.sender) ?? asRecord(rec.from);
  const recipient = asRecord(rec.recipient);
  const readAt = asString(rec.readAt);
  return {
    id: asString(rec.id) ?? '',
    subject: asString(rec.subject),
    body: asString(rec.body) ?? asString(rec.content) ?? asString(rec.text) ?? '',
    senderId: asString(sender?.id),
    senderName:
      asString(sender?.name) ?? asString(sender?.fullName) ?? asString(rec.senderName) ?? '—',
    recipientName:
      asString(recipient?.name) ?? asString(recipient?.fullName) ?? asString(rec.recipientName),
    readAt,
    createdAt: asString(rec.createdAt),
    unread: typeof rec.unread === 'boolean' ? rec.unread : readAt === null,
  };
}

export function normalizeContact(value: unknown): MessageContact {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    name: asString(rec.name) ?? asString(rec.fullName) ?? '',
    role: asString(rec.role),
  };
}

/**
 * `/auth/me` ships a flat `{ id, email, name, nameAr, roles, perms }`; older or
 * alternative shapes may wrap the user under `user`. Both are handled here.
 */
export function normalizeProfile(value: unknown): FayaProfile {
  const rec = asRecord(value) ?? {};
  const wrapped = asRecord(rec.user);
  const userRec = wrapped ?? rec;
  const rolesSource = [rec.roles, wrapped?.roles].find((candidate) => Array.isArray(candidate));
  return {
    user: {
      id: asString(userRec.id),
      name: asString(userRec.name) ?? asString(userRec.fullName) ?? '',
      nameAr: asString(userRec.nameAr) ?? asString(userRec.fullNameAr),
      email: asString(userRec.email),
      raw: userRec,
    },
    roles: asArray(rolesSource)
      .map((role) => asString(role) ?? '')
      .filter((role) => role.length > 0),
    raw: value,
  };
}

// ---------------------------------------------------- homework (batch 2a)

function normalizeHomeworkSubmission(value: unknown): HomeworkSubmissionView | null {
  const rec = asRecord(value);
  if (!rec) return null;
  return {
    status: asString(rec.status),
    submittedAt: asString(rec.submittedAt),
    late: rec.late === true,
    score: asNumber(rec.score),
    feedback: asString(rec.feedback),
    content: asString(rec.content),
    fileUrl: asString(rec.fileUrl),
  };
}

/** Mirrors the STUDENT row of GET /api/v1/assignments (flat `teacherName`). */
export function normalizeHomework(value: unknown): HomeworkItem {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    title: asString(rec.title) ?? '',
    titleAr: asString(rec.titleAr),
    description: asString(rec.description),
    dueDate: asString(rec.dueDate),
    maxScore: asNumber(rec.maxScore) ?? 0,
    status: asString(rec.status) ?? '',
    classRoom: normalizeClassRoom(rec.classRoom, rec),
    subject: normalizeSubject(rec.subject),
    teacherName: asString(rec.teacherName),
    mySubmission: normalizeHomeworkSubmission(rec.mySubmission),
  };
}

// ---------------------------------------------------- courses (batch 2a)

export function normalizeCourseSummary(value: unknown): CourseSummary {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    title: asString(rec.title) ?? '',
    titleAr: asString(rec.titleAr),
    description: asString(rec.description),
    status: asString(rec.status) ?? '',
    classRoom: normalizeClassRoom(rec.classRoom, rec),
    subject: normalizeSubject(rec.subject),
    teacherName: asString(rec.teacherName),
    lessonCount: asNumber(rec.lessonCount) ?? 0,
  };
}

function normalizeLesson(value: unknown): LessonItem {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    title: asString(rec.title) ?? '',
    titleAr: asString(rec.titleAr),
    content: asString(rec.content),
    videoUrl: asString(rec.videoUrl),
    materialUrl: asString(rec.materialUrl),
    orderIndex: asNumber(rec.orderIndex) ?? 0,
    completed: typeof rec.completed === 'boolean' ? rec.completed : null,
  };
}

export function normalizeCourseDetail(value: unknown): CourseDetail {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    title: asString(rec.title) ?? '',
    titleAr: asString(rec.titleAr),
    description: asString(rec.description),
    status: asString(rec.status) ?? '',
    classRoom: normalizeClassRoom(rec.classRoom, rec),
    subject: normalizeSubject(rec.subject),
    teacherName: asString(rec.teacherName),
    lessons: asArray(rec.lessons).map(normalizeLesson),
  };
}

// ---------------------------------------------------- absences (self-view)

function normalizeAbsenceMonth(value: unknown): AbsenceMonth {
  const rec = asRecord(value) ?? {};
  return {
    month: asString(rec.month) ?? '',
    present: asNumber(rec.present) ?? 0,
    late: asNumber(rec.late) ?? 0,
    absent: asNumber(rec.absent) ?? 0,
    excused: asNumber(rec.excused) ?? 0,
    rate: asNumber(rec.rate),
  };
}

function normalizeAbsenceRecord(value: unknown): AbsenceRecord {
  const rec = asRecord(value) ?? {};
  return {
    date: asString(rec.date),
    status: asString(rec.status) ?? '',
    minutesLate: asNumber(rec.minutesLate),
    absenceReason: asString(rec.absenceReason) ?? asString(rec.reason),
    approvalStatus: asString(rec.approvalStatus),
  };
}

export function normalizeAbsences(value: unknown): AbsencesPayload {
  const rec = asRecord(value) ?? {};
  const studentRec = asRecord(rec.student) ?? {};
  return {
    student: {
      studentId: asString(studentRec.studentId) ?? '',
      fullName: asString(studentRec.fullName) ?? '',
      fullNameAr: asString(studentRec.fullNameAr),
      studentNo: asString(studentRec.studentNo) ?? '',
    },
    monthly: asArray(rec.monthly).map(normalizeAbsenceMonth),
    records: asArray(rec.records).map(normalizeAbsenceRecord),
  };
}

// ------------------------------------------------------ exams (batch 2b)

function normalizeTerm(value: unknown): TermRef | null {
  const rec = asRecord(value);
  if (!rec) return null;
  return {
    id: asString(rec.id) ?? '',
    name: asString(rec.name) ?? '',
  };
}

function normalizeExamResult(value: unknown): ExamResultRow {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    attemptNo: asNumber(rec.attemptNo) ?? 0,
    status: asString(rec.status) ?? '',
    score: asNumber(rec.score),
    grade: asString(rec.grade),
    published: rec.published === true,
    startedAt: asString(rec.startedAt),
    submittedAt: asString(rec.submittedAt),
  };
}

function normalizeActiveAttempt(value: unknown): ActiveAttemptRef | null {
  const rec = asRecord(value);
  if (!rec) return null;
  return {
    attemptNo: asNumber(rec.attemptNo) ?? 0,
    startedAt: asString(rec.startedAt),
  };
}

/** Mirrors the STUDENT row of GET /api/v1/exams (own class only, no DRAFT). */
export function normalizeExamListItem(value: unknown): ExamListItem {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    title: asString(rec.title) ?? '',
    titleAr: asString(rec.titleAr),
    type: asString(rec.type) ?? '',
    examDate: asString(rec.examDate),
    durationMin: asNumber(rec.durationMin),
    totalScore: asNumber(rec.totalScore),
    status: asString(rec.status) ?? '',
    classRoom: normalizeClassRoom(rec.classRoom, rec),
    subject: normalizeSubject(rec.subject),
  };
}

/**
 * GET /api/v1/exams/{id} ships { exam:{…}, results, bestScore, activeAttempt };
 * flattened here. A flat payload (exam fields at the top level) is accepted
 * too so the normalizer keeps working if the route shape changes.
 */
export function normalizeExamDetail(value: unknown): ExamDetail {
  const rec = asRecord(value) ?? {};
  const exam = asRecord(rec.exam) ?? rec;
  return {
    id: asString(exam.id) ?? asString(rec.id) ?? '',
    title: asString(exam.title) ?? '',
    titleAr: asString(exam.titleAr),
    type: asString(exam.type) ?? '',
    examDate: asString(exam.examDate),
    closesAt: asString(exam.closesAt),
    maxAttempts: asNumber(exam.maxAttempts),
    attemptsUsed: asNumber(exam.attemptsUsed),
    durationMin: asNumber(exam.durationMin),
    totalScore: asNumber(exam.totalScore),
    status: asString(exam.status) ?? '',
    shuffleQuestions: exam.shuffleQuestions === true,
    shuffleOptions: exam.shuffleOptions === true,
    classRoom: normalizeClassRoom(exam.classRoom, exam),
    subject: normalizeSubject(exam.subject),
    term: normalizeTerm(exam.term),
    questionCount: asNumber(exam.questionCount) ?? 0,
    results: asArray(rec.results).map(normalizeExamResult),
    bestScore: asNumber(rec.bestScore),
    activeAttempt: normalizeActiveAttempt(rec.activeAttempt),
  };
}

function normalizeExamQuestion(value: unknown): ExamQuestion {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    type: asString(rec.type) ?? '',
    text: asString(rec.text) ?? '',
    textAr: asString(rec.textAr),
    options:
      rec.options === null || rec.options === undefined
        ? null
        : asArray(rec.options)
            .map((option) => asString(option) ?? '')
            .filter((option) => option.length > 0),
    points: asNumber(rec.points) ?? 0,
  };
}

function normalizeAnswerMap(value: unknown): Record<string, string> {
  const rec = asRecord(value);
  if (!rec) return {};
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(rec)) {
    const str = asString(raw);
    if (str !== null) out[key] = str;
  }
  return out;
}

/**
 * GET/POST /api/v1/exams/{id}/attempt payload ({ active:false } normalizes to
 * an inactive attempt with an empty question list). The server strips
 * correctAnswer — nothing to remove here. attemptId is kept (N1): the on-phone
 * copy of unconfirmed answers is filed under it; without it no copy is kept.
 */
export function normalizeExamAttempt(value: unknown): ExamAttempt {
  const rec = asRecord(value) ?? {};
  return {
    active: rec.active === true,
    attemptId: asString(rec.attemptId),
    attemptNo: asNumber(rec.attemptNo) ?? 0,
    startedAt: asString(rec.startedAt),
    remainingSeconds: Math.max(0, asNumber(rec.remainingSeconds) ?? 0),
    serverTime: asString(rec.serverTime),
    durationMin: asNumber(rec.durationMin),
    questions: asArray(rec.questions).map(normalizeExamQuestion),
    answers: normalizeAnswerMap(rec.answers),
  };
}

/** POST /api/v1/exams/{id}/attempt/submit response body. */
export function normalizeExamSubmitResult(value: unknown): ExamSubmitResult {
  const rec = asRecord(value) ?? {};
  return {
    submitted: rec.submitted === true,
    attemptNo: asNumber(rec.attemptNo) ?? 0,
    status: asString(rec.status) ?? '',
    objectiveScore: asNumber(rec.objectiveScore),
    objectiveMax: asNumber(rec.objectiveMax),
    manualMax: asNumber(rec.manualMax),
    score: asNumber(rec.score),
    grade: asString(rec.grade),
  };
}

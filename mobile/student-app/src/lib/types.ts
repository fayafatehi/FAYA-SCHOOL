/** Shared types for API payloads (normalized shapes used by the UI). */

export type Locale = 'en' | 'ar';

export type SubjectRef = { name: string; nameAr: string | null };
export type ClassRoomRef = { id: string; name: string; nameAr: string | null };

export type StudentIdentity = {
  fullName: string;
  fullNameAr: string | null;
  studentNo: string;
};

export type SubmissionRef = {
  /** Present in parent-payload submissions; absent on the student self-view. */
  studentId?: string | null;
  status: string | null;
  submittedAt: string | null;
  score: number | null;
};

export type UpcomingAssignment = {
  id: string;
  title: string;
  titleAr: string | null;
  dueDate: string | null;
  maxScore: number;
  subject: SubjectRef | null;
  mySubmission: SubmissionRef | null;
};

export type UpcomingExam = {
  id: string;
  title: string;
  titleAr: string | null;
  type: string;
  examDate: string | null;
  durationMin: number | null;
  totalScore: number | null;
  subject: SubjectRef | null;
};

export type RecentGrade = {
  id: string;
  type: string;
  score: number;
  maxScore: number;
  createdAt: string | null;
  subject: SubjectRef | null;
};

/**
 * GET /api/v1/portal/summary for a STUDENT session. `student` is null when no
 * student profile is linked to the account; `attendanceRate` is null when
 * there is no attendance data (rendered as "no data", never 0%).
 * `upcomingExams` ships on the live payload and is normalized here, rendered
 * in a later batch (online exams outlook).
 */
export type StudentSummary = {
  role: string;
  student: StudentIdentity | null;
  classRoom: ClassRoomRef | null;
  unreadMessages: number;
  unreadNotifications: number;
  attendanceRate: number | null;
  upcomingAssignments: UpcomingAssignment[];
  upcomingExams: UpcomingExam[];
  recentGrades: RecentGrade[];
};

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  titleAr: string | null;
  body: string;
  bodyAr: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string | null;
};

export type NotificationsPage = {
  unreadCount: number;
  items: NotificationItem[];
};

export type MessageItem = {
  id: string;
  subject: string | null;
  body: string;
  senderId: string | null;
  senderName: string;
  recipientName: string | null;
  readAt: string | null;
  createdAt: string | null;
  unread: boolean;
};

export type MessageContact = {
  id: string;
  name: string;
  role: string | null;
};

export type ProfileUser = {
  id: string | null;
  name: string;
  nameAr: string | null;
  email: string | null;
  raw: Record<string, unknown>;
};

export type FayaProfile = {
  user: ProfileUser | null;
  roles: string[];
  raw: unknown;
};

// --------------------------------------------------------------- Absences

export type AbsenceStudent = {
  studentId: string;
  fullName: string;
  fullNameAr: string | null;
  studentNo: string;
};

export type AbsenceMonth = {
  /** "YYYY-MM" */
  month: string;
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** Attendance percentage 0-100, or null when the month has no records. */
  rate: number | null;
};

export type AbsenceRecord = {
  date: string | null;
  status: string;
  minutesLate: number | null;
  absenceReason: string | null;
  approvalStatus: string | null;
};

export type AbsencesPayload = {
  student: AbsenceStudent;
  monthly: AbsenceMonth[];
  records: AbsenceRecord[];
};

// ------------------------------------------------------- Message compose

export type ComposeInput = {
  recipientId: string;
  subject: string;
  body: string;
};

// ---------------------------------------------------------- Homework 2a

/**
 * The student's OWN submission, inlined on GET /api/v1/assignments rows
 * (STUDENT scope). `late` is computed server-side against the due date;
 * `content`/`fileUrl` ship so a re-submission can be prefilled.
 */
export type HomeworkSubmissionView = {
  status: string | null;
  submittedAt: string | null;
  late: boolean;
  score: number | null;
  feedback: string | null;
  content: string | null;
  fileUrl: string | null;
};

/**
 * GET /api/v1/assignments (STUDENT scope): class-scoped rows with the own
 * submission inlined. `status` is the assignment lifecycle enum
 * DRAFT/PUBLISHED/CLOSED (PUBLISHED default; CLOSED hides the submit form).
 */
export type HomeworkItem = {
  id: string;
  title: string;
  titleAr: string | null;
  description: string | null;
  dueDate: string | null;
  maxScore: number;
  status: string;
  classRoom: ClassRoomRef | null;
  subject: SubjectRef | null;
  /** Flat string (the route ships `teacherName`, not a `teacher{}` object). */
  teacherName: string | null;
  mySubmission: HomeworkSubmissionView | null;
};

/** A locally picked attachment before upload (expo-document-picker asset). */
export type PickedFile = {
  uri: string;
  name: string;
  /** Bytes; 0 when the picker does not report a size (server still enforces). */
  size: number;
  mimeType: string | null;
};

/** Multipart POST /assignments/{id}/submissions draft (text and/or file). */
export type SubmissionDraft = {
  content: string;
  file: PickedFile | null;
  /** M5: remove the previously handed-in file with this submission. */
  removeFile?: boolean;
};

// ----------------------------------------------------------- Courses 2a

/** GET /api/v1/courses (STUDENT scope): published courses for the class. */
export type CourseSummary = {
  id: string;
  title: string;
  titleAr: string | null;
  description: string | null;
  status: string;
  classRoom: ClassRoomRef | null;
  subject: SubjectRef | null;
  teacherName: string | null;
  lessonCount: number;
};

/** One lesson row of GET /api/v1/courses/{id} (orderIndex order, server-sorted). */
export type LessonItem = {
  id: string;
  title: string;
  titleAr: string | null;
  /** Lesson body text (the route ships `content`, not `textContent`). */
  content: string | null;
  videoUrl: string | null;
  materialUrl: string | null;
  orderIndex: number;
  /** Completion flag for STUDENT sessions (drives the progress bar). */
  completed: boolean | null;
};

/** GET /api/v1/courses/{id} (STUDENT scope) with the lesson list + progress. */
export type CourseDetail = {
  id: string;
  title: string;
  titleAr: string | null;
  description: string | null;
  status: string;
  classRoom: ClassRoomRef | null;
  subject: SubjectRef | null;
  teacherName: string | null;
  lessons: LessonItem[];
};

/** POST /api/v1/lessons/{id}/progress response body. */
export type LessonProgressResult = {
  lessonId: string;
  completed: boolean;
};

// ------------------------------------------------------------- Exams 2b

/** Term reference (GET /exams/{id} detail + report cards). */
export type TermRef = { id: string; name: string };

/**
 * GET /api/v1/exams row (STUDENT scope: own class only, no DRAFT, sorted by
 * examDate asc). status lifecycle: SCHEDULED | PUBLISHED | CLOSED.
 */
export type ExamListItem = {
  id: string;
  title: string;
  titleAr: string | null;
  type: string;
  examDate: string | null;
  durationMin: number | null;
  totalScore: number | null;
  status: string;
  classRoom: ClassRoomRef | null;
  subject: SubjectRef | null;
};

/**
 * One attempt row of GET /api/v1/exams/{id} (student sees only own published
 * results; IN_PROGRESS rows are included so an attempt can be resumed).
 */
export type ExamResultRow = {
  id: string;
  attemptNo: number;
  status: string;
  score: number | null;
  grade: string | null;
  published: boolean;
  startedAt: string | null;
  submittedAt: string | null;
};

/** In-progress attempt reference on the exam detail payload. */
export type ActiveAttemptRef = {
  attemptNo: number;
  startedAt: string | null;
};

/**
 * GET /api/v1/exams/{id} (STUDENT scope) — flattened from the
 * { exam, results, bestScore, activeAttempt } envelope by the normalizer.
 */
export type ExamDetail = {
  id: string;
  title: string;
  titleAr: string | null;
  type: string;
  examDate: string | null;
  /** When new attempts stop being accepted (null = no closing time set). */
  closesAt: string | null;
  /** Attempt cap from the server (null = unknown — never gate on it). */
  maxAttempts: number | null;
  /** Attempts already used (server-side count, includes the active one). */
  attemptsUsed: number | null;
  durationMin: number | null;
  totalScore: number | null;
  status: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  classRoom: ClassRoomRef | null;
  subject: SubjectRef | null;
  term: TermRef | null;
  questionCount: number;
  results: ExamResultRow[];
  bestScore: number | null;
  activeAttempt: ActiveAttemptRef | null;
};

/**
 * One question of the active attempt payload. ids are ExamQuestion ids;
 * options ship for MCQ/TRUE_FALSE (the exact option string is the answer
 * value). Essay-style types arrive as any non-MCQ/TRUE_FALSE type.
 */
export type ExamQuestion = {
  id: string;
  type: string;
  text: string;
  textAr: string | null;
  options: string[] | null;
  points: number;
};

/**
 * GET/POST /api/v1/exams/{id}/attempt payload (POST success = same shape with
 * active:true). remainingSeconds/serverTime are the server's clock — the only
 * trusted source for the countdown. answers maps questionId → saved value.
 * attemptId is the server's primary key of the IN_PROGRESS attempt row (N1):
 * the on-phone copy of unconfirmed answers is filed under it, so two students
 * on one shared phone can never read each other's answers.
 */
export type ExamAttempt = {
  active: boolean;
  attemptId?: string | null;
  attemptNo: number;
  startedAt: string | null;
  remainingSeconds: number;
  serverTime: string | null;
  durationMin: number | null;
  questions: ExamQuestion[];
  answers: Record<string, string>;
};

/** PATCH /api/v1/exams/{id}/attempt response body. */
export type ExamSaveResult = {
  saved: boolean;
  savedCount: number;
};

/**
 * POST /api/v1/exams/{id}/attempt/submit response. GRADED = fully
 * auto-graded (score+grade filled); SUBMITTED = contains essay questions
 * awaiting teacher grading (score null).
 */
export type ExamSubmitResult = {
  submitted: boolean;
  attemptNo: number;
  status: string;
  objectiveScore: number | null;
  objectiveMax: number | null;
  manualMax: number | null;
  score: number | null;
  grade: string | null;
};

// ------------------------------------------------------- Report cards 2b

/** One subject line of a report card (per classSubject aggregate). */
export type ReportCardLine = {
  classSubjectId: string;
  subject: SubjectRef | null;
  recordCount: number;
  weighted: boolean;
  average: number | null;
  letter: string | null;
};

/**
 * GET /api/v1/report-cards row (STUDENT scope, published-only). totalScore/
 * average/rank/letter are null when the school has not filled them; gpa is
 * always a number per the contract.
 */
export type ReportCard = {
  id: string;
  term: TermRef | null;
  totalScore: number | null;
  average: number | null;
  rank: number | null;
  gpa: number;
  letter: string | null;
  comment: string | null;
  publishedAt: string | null;
  lines: ReportCardLine[];
};

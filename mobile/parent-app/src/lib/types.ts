/** Shared types for API payloads (normalized shapes used by the UI). */

export type Locale = 'en' | 'ar';

export type SubjectRef = { name: string; nameAr: string | null };
export type ClassRoomRef = { id: string; name: string; nameAr: string | null };

export type SubmissionRef = {
  studentId: string;
  status: string | null;
  submittedAt: string | null;
  score: number | null;
};

export type UpcomingAssignment = {
  id: string;
  title: string;
  titleAr: string | null;
  dueDate: string | null;
  subject: SubjectRef | null;
  mySubmission: SubmissionRef | null;
};

export type RecentGrade = {
  id: string;
  type: string;
  score: number;
  maxScore: number;
  createdAt: string | null;
  subject: SubjectRef | null;
};

export type ChildSummary = {
  studentId: string;
  fullName: string;
  fullNameAr: string | null;
  studentNo: string;
  classRoom: ClassRoomRef | null;
  outstandingBalance: number;
  absenceCountThisMonth: number;
  /** Percentage 0-100, or null when there is no attendance data yet. */
  attendanceRate: number | null;
  upcomingAssignments: UpcomingAssignment[];
  recentGrades: RecentGrade[];
};

export type ParentSummary = {
  role: string;
  children: ChildSummary[];
  unreadMessages: number;
  unreadNotifications: number;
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

// ------------------------------------------------------------------ Fees

export type FeeChild = { studentId: string; fullName: string };

export type FeeInvoice = {
  id: string;
  invoiceNo: string;
  issueDate: string | null;
  dueDate: string | null;
  total: number;
  paid: number;
  balance: number;
  status: string;
};

export type FeePayment = {
  id: string;
  receiptNo: string;
  amount: number;
  method: string;
  reference: string | null;
  createdAt: string | null;
};

export type FeesPayload = {
  child: FeeChild;
  invoices: FeeInvoice[];
  payments: FeePayment[];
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

// ------------------------------------------------------------ Appointments

export type AppointmentStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'RESCHEDULED' | 'COMPLETED';

export type AppointmentItem = {
  id: string;
  status: string;
  preferredAt: string | null;
  proposedAt: string | null;
  reason: string;
  responseNote: string | null;
  teacher: { id: string; fullName: string; fullNameAr: string | null };
  parent: { id: string; name: string };
  student: { id: string; fullName: string; fullNameAr: string | null } | null;
  createdAt: string | null;
};

export type AppointmentCreateInput = {
  teacherId: string;
  studentId?: string;
  /** ISO date-time in the future. */
  preferredAt: string;
  reason: string;
};

export type AppointmentRespondInput = {
  status: 'APPROVED' | 'DECLINED';
  responseNote?: string;
};

// ------------------------------------------------------- Message compose

export type ComposeInput = {
  recipientId: string;
  subject: string;
  body: string;
};

/**
 * Defensive normalizers: coerce arbitrary (possibly extended) API payloads
 * into the strict shapes declared in ./types.ts. Pure functions only.
 */
import type {
  AbsenceMonth,
  AbsenceRecord,
  AbsencesPayload,
  AppointmentItem,
  ChildSummary,
  ClassRoomRef,
  FeeInvoice,
  FeePayment,
  FeesPayload,
  FayaProfile,
  MessageContact,
  MessageItem,
  NotificationItem,
  NotificationsPage,
  ParentSummary,
  RecentGrade,
  SubjectRef,
  SubmissionRef,
  UpcomingAssignment,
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

function normalizeSubject(value: unknown): SubjectRef | null {
  const rec = asRecord(value);
  if (!rec) return null;
  return {
    name: asString(rec.name) ?? '',
    nameAr: asString(rec.nameAr),
  };
}

function normalizeClassRoom(value: unknown, rec: Record<string, unknown>): ClassRoomRef | null {
  const nested = asRecord(value);
  if (nested) {
    return {
      id: asString(nested.id) ?? asString(rec.classRoomId) ?? '',
      name: asString(nested.name) ?? asString(rec.className) ?? '',
      nameAr: asString(nested.nameAr) ?? asString(rec.classNameAr),
    };
  }
  // Flat shape actually shipped by the API: classRoomId / className / classNameAr.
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
    studentId: asString(rec.studentId) ?? '',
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
    subject: normalizeSubject(rec.subject),
    mySubmission: normalizeSubmission(rec.mySubmission),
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

function normalizeChild(value: unknown): ChildSummary {
  const rec = asRecord(value) ?? {};
  return {
    studentId: asString(rec.studentId) ?? '',
    fullName: asString(rec.fullName) ?? '',
    fullNameAr: asString(rec.fullNameAr),
    studentNo: asString(rec.studentNo) ?? '',
    classRoom: normalizeClassRoom(rec.classRoom, rec),
    outstandingBalance: asNumber(rec.outstandingBalance) ?? 0,
    absenceCountThisMonth: asNumber(rec.absenceCountThisMonth) ?? 0,
    attendanceRate: asNumber(rec.attendanceRate),
    upcomingAssignments: asArray(rec.upcomingAssignments).map(normalizeAssignment),
    recentGrades: asArray(rec.recentGrades).map(normalizeGrade),
  };
}

export function normalizeSummary(value: unknown): ParentSummary {
  const rec = asRecord(value) ?? {};
  return {
    role: asString(rec.role) ?? '',
    children: asArray(rec.children).map(normalizeChild),
    unreadMessages: asNumber(rec.unreadMessages) ?? 0,
    unreadNotifications: asNumber(rec.unreadNotifications) ?? 0,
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

// ------------------------------------------------------- batch 2: fees

/** Non-finite/missing numbers fall back to `fallback` (0 by default). */
function moneyOr(value: unknown, fallback = 0): number {
  const num = asNumber(value);
  return num === null ? fallback : num;
}

function normalizeInvoice(value: unknown): FeeInvoice {
  const rec = asRecord(value) ?? {};
  const total = moneyOr(rec.total);
  const paid = moneyOr(rec.paid);
  // The API ships balance = total - paid; recompute when missing/invalid.
  const balanceRaw = asNumber(rec.balance);
  return {
    id: asString(rec.id) ?? '',
    invoiceNo: asString(rec.invoiceNo) ?? '',
    issueDate: asString(rec.issueDate),
    dueDate: asString(rec.dueDate),
    total,
    paid,
    balance: balanceRaw === null ? Math.round((total - paid) * 100) / 100 : balanceRaw,
    status: asString(rec.status) ?? '',
  };
}

function normalizePayment(value: unknown): FeePayment {
  const rec = asRecord(value) ?? {};
  return {
    id: asString(rec.id) ?? '',
    receiptNo: asString(rec.receiptNo) ?? '',
    amount: moneyOr(rec.amount),
    method: asString(rec.method) ?? '',
    reference: asString(rec.reference),
    createdAt: asString(rec.createdAt) ?? asString(rec.paidAt),
  };
}

export function normalizeFees(value: unknown): FeesPayload {
  const rec = asRecord(value) ?? {};
  const childRec = asRecord(rec.child) ?? {};
  return {
    child: {
      studentId: asString(childRec.studentId) ?? '',
      fullName: asString(childRec.fullName) ?? '',
    },
    invoices: asArray(rec.invoices).map(normalizeInvoice),
    payments: asArray(rec.payments).map(normalizePayment),
  };
}

// ---------------------------------------------------- batch 2: absences

function normalizeAbsenceMonth(value: unknown): AbsenceMonth {
  const rec = asRecord(value) ?? {};
  return {
    month: asString(rec.month) ?? '',
    present: moneyOr(rec.present),
    late: moneyOr(rec.late),
    absent: moneyOr(rec.absent),
    excused: moneyOr(rec.excused),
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

// -------------------------------------------------- batch 2: appointments

function normalizePersonName(record: unknown, keys: string[]): string {
  const rec = asRecord(record);
  if (!rec) return '';
  for (const key of keys) {
    const value = asString(rec[key]);
    if (value) return value;
  }
  return '';
}

export function normalizeAppointment(value: unknown): AppointmentItem {
  const rec = asRecord(value) ?? {};
  const teacherRec = asRecord(rec.teacher) ?? {};
  const parentRec = asRecord(rec.parent) ?? {};
  const studentRec = asRecord(rec.student);
  return {
    id: asString(rec.id) ?? '',
    status: asString(rec.status) ?? '',
    preferredAt: asString(rec.preferredAt),
    proposedAt: asString(rec.proposedAt),
    reason: asString(rec.reason) ?? '',
    responseNote: asString(rec.responseNote),
    teacher: {
      id: asString(teacherRec.id) ?? '',
      fullName: normalizePersonName(teacherRec, ['fullName', 'name']),
      fullNameAr: asString(teacherRec.fullNameAr),
    },
    parent: {
      id: asString(parentRec.id) ?? '',
      name: normalizePersonName(parentRec, ['name', 'fullName']),
    },
    student: studentRec
      ? {
          id: asString(studentRec.id) ?? '',
          fullName: normalizePersonName(studentRec, ['fullName', 'name']),
          fullNameAr: asString(studentRec.fullNameAr),
        }
      : null,
    createdAt: asString(rec.createdAt),
  };
}

// Granular permission catalog. Keys follow "module:action".
// "*" wildcard is granted to SUPER_ADMIN.

export interface PermissionDef {
  key: string
  name: string
  nameAr: string
  category: string
}

export const PERMISSION_CATEGORIES = [
  "dashboard",
  "students",
  "staff",
  "academics",
  "attendance",
  "learning",
  "finance",
  "operations",
  "communication",
  "integrations",
  "administration",
] as const

export const PERMISSIONS: PermissionDef[] = [
  { key: "dashboard:read", name: "View dashboard", nameAr: "عرض لوحة التحكم", category: "dashboard" },

  { key: "students:read", name: "View students", nameAr: "عرض الطلاب", category: "students" },
  { key: "students:create", name: "Create students", nameAr: "إضافة طلاب", category: "students" },
  { key: "students:update", name: "Edit students", nameAr: "تعديل الطلاب", category: "students" },
  { key: "students:delete", name: "Delete students", nameAr: "حذف الطلاب", category: "students" },
  { key: "students:export", name: "Export students", nameAr: "تصدير الطلاب", category: "students" },
  { key: "guardians:read", name: "View guardians", nameAr: "عرض أولياء الأمور", category: "students" },
  { key: "guardians:manage", name: "Manage guardians", nameAr: "إدارة أولياء الأمور", category: "students" },
  { key: "admissions:read", name: "View admissions", nameAr: "عرض الطلبات التسجيل", category: "students" },
  { key: "admissions:manage", name: "Manage admissions", nameAr: "إدارة الطلبات التسجيل", category: "students" },
  { key: "documents:manage", name: "Manage student documents", nameAr: "إدارة مستندات الطلاب", category: "students" },
  { key: "health:read", name: "View student health data", nameAr: "عرض البيانات الصحية للطالب", category: "students" },
  { key: "health:manage", name: "Manage student health data", nameAr: "إدارة البيانات الصحية للطالب", category: "students" },
  { key: "discipline:read", name: "View discipline records", nameAr: "عرض السجلات السلوكية", category: "students" },
  { key: "discipline:manage", name: "Manage discipline records", nameAr: "إدارة السجلات السلوكية", category: "students" },

  { key: "staff:read", name: "View staff", nameAr: "عرض الموظفين", category: "staff" },
  { key: "staff:create", name: "Create staff", nameAr: "إضافة موظفين", category: "staff" },
  { key: "staff:update", name: "Edit staff", nameAr: "تعديل الموظفين", category: "staff" },
  { key: "staff:delete", name: "Delete staff", nameAr: "حذف الموظفين", category: "staff" },
  { key: "hr:read", name: "View HR", nameAr: "عرض الموارد البشرية", category: "staff" },
  { key: "hr:manage", name: "Manage HR", nameAr: "إدارة الموارد البشرية", category: "staff" },

  { key: "academic:read", name: "View academic setup", nameAr: "عرض الإعداد الأكاديمي", category: "academics" },
  { key: "live:read", name: "View live sessions", nameAr: "عرض الحصص المباشرة", category: "academics" },
  { key: "live:manage", name: "Manage live sessions", nameAr: "إدارة الحصص المباشرة", category: "academics" },
  { key: "academic:manage", name: "Manage academic setup", nameAr: "إدارة الإعداد الأكاديمي", category: "academics" },
  { key: "classes:read", name: "View classes", nameAr: "عرض الصفوف", category: "academics" },
  { key: "classes:manage", name: "Manage classes", nameAr: "إدارة الصفوف", category: "academics" },
  { key: "subjects:read", name: "View subjects", nameAr: "عرض المواد", category: "academics" },
  { key: "subjects:manage", name: "Manage subjects", nameAr: "إدارة المواد", category: "academics" },
  { key: "timetable:read", name: "View timetable", nameAr: "عرض الجدول", category: "academics" },
  { key: "timetable:manage", name: "Manage timetable", nameAr: "إدارة الجدول", category: "academics" },
  { key: "exams:read", name: "View exams", nameAr: "عرض الاختبارات", category: "academics" },
  { key: "exams:manage", name: "Manage exams", nameAr: "إدارة الاختبارات", category: "academics" },
  { key: "questions:read", name: "View question bank", nameAr: "عرض بنك الأسئلة", category: "academics" },
  { key: "questions:manage", name: "Manage question bank", nameAr: "إدارة بنك الأسئلة", category: "academics" },
  { key: "exams:grade", name: "Grade exams", nameAr: "رصد درجات الاختبارات", category: "academics" },
  { key: "grades:read", name: "View grades", nameAr: "عرض الدرجات", category: "academics" },
  { key: "grades:manage", name: "Manage grades", nameAr: "إدارة الدرجات", category: "academics" },

  { key: "attendance:read", name: "View attendance", nameAr: "عرض الحضور", category: "attendance" },
  { key: "attendance:mark", name: "Mark attendance", nameAr: "رصد الحضور", category: "attendance" },
  { key: "attendance:approve", name: "Approve absences", nameAr: "اعتماد الإذن بالغياب", category: "attendance" },
  { key: "attendance:export", name: "Export attendance", nameAr: "تصدير الحضور", category: "attendance" },

  { key: "assignments:read", name: "View assignments", nameAr: "عرض الواجبات", category: "learning" },
  { key: "assignments:manage", name: "Manage assignments", nameAr: "إدارة الواجبات", category: "learning" },
  { key: "assignments:grade", name: "Grade assignments", nameAr: "تصحيح الواجبات", category: "learning" },
  { key: "lms:read", name: "View courses", nameAr: "عرض المقررات", category: "learning" },
  { key: "lms:manage", name: "Manage courses", nameAr: "إدارة المقررات", category: "learning" },

  { key: "finance:read", name: "View finance", nameAr: "عرض المالية", category: "finance" },
  { key: "finance:manage", name: "Manage finance", nameAr: "إدارة المالية", category: "finance" },
  // S5: approving or rejecting a refund and a discounted invoice. Held by the
  // school administrator and the super administrator — never by the accountant,
  // and never by the person who asked for the refund or made the invoice.
  { key: "finance:approve", name: "Approve refunds and discounts", nameAr: "اعتماد المرتجعات والخصومات", category: "finance" },
  { key: "finance:export", name: "Export finance", nameAr: "تصدير المالية", category: "finance" },

  { key: "library:read", name: "View library", nameAr: "عرض المكتبة", category: "operations" },
  { key: "library:manage", name: "Manage library", nameAr: "إدارة المكتبة", category: "operations" },
  { key: "transport:read", name: "View transportation", nameAr: "عرض النقل المدرسي", category: "operations" },

  { key: "notify:read", name: "View notification center", nameAr: "عرض مركز الإشعارات", category: "integrations" },
  { key: "notify:send", name: "Send notifications", nameAr: "إرسال الإشعارات", category: "integrations" },
  { key: "messages:review", name: "Review messages with a reason", nameAr: "مراجعة الرسائل بسبب مُسجّل", category: "communication" },
  { key: "integrations:manage", name: "Manage integrations", nameAr: "إدارة التكاملات", category: "integrations" },
  { key: "webhooks:read", name: "View webhooks", nameAr: "عرض خطافات الويب", category: "integrations" },
  { key: "webhooks:manage", name: "Manage webhooks", nameAr: "إدارة خطافات الويب", category: "integrations" },
  { key: "transport:manage", name: "Manage transportation", nameAr: "إدارة النقل المدرسي", category: "operations" },
  { key: "concerns:manage", name: "Handle reported concerns", nameAr: "معالجة البلاغات", category: "operations" },

  { key: "announcements:read", name: "View announcements", nameAr: "عرض الإعلانات", category: "communication" },
  { key: "announcements:manage", name: "Manage announcements", nameAr: "إدارة الإعلانات", category: "communication" },
  { key: "calendar:read", name: "View calendar", nameAr: "عرض التقويم", category: "communication" },
  { key: "calendar:manage", name: "Manage calendar", nameAr: "إدارة التقويم", category: "communication" },

  { key: "reports:read", name: "View reports", nameAr: "عرض التقارير", category: "administration" },
  { key: "users:read", name: "View users", nameAr: "عرض المستخدمين", category: "administration" },
  { key: "users:create", name: "Create users", nameAr: "إضافة مستخدمين", category: "administration" },
  { key: "users:update", name: "Edit users", nameAr: "تعديل المستخدمين", category: "administration" },
  { key: "users:delete", name: "Delete users", nameAr: "حذف المستخدمين", category: "administration" },
  { key: "roles:read", name: "View roles", nameAr: "عرض الأدوار", category: "administration" },
  { key: "roles:manage", name: "Manage roles", nameAr: "إدارة الأدوار", category: "administration" },
  { key: "settings:read", name: "View settings", nameAr: "عرض الإعدادات", category: "administration" },
  { key: "settings:manage", name: "Manage settings", nameAr: "إدارة الإعدادات", category: "administration" },
  { key: "audit:read", name: "View audit log", nameAr: "عرض سجل التدقيق", category: "administration" },
]

export const ALL_PERMISSION_KEYS = PERMISSIONS.map((p) => p.key)

/** The built-in roles. */
export const ROLES: { key: string; name: string; nameAr: string; description: string }[] = [
  { key: "SUPER_ADMIN", name: "Super Administrator", nameAr: "مدير النظام", description: "Full platform control" },
  { key: "SCHOOL_ADMIN", name: "School Administrator", nameAr: "مدير المدرسة", description: "School configuration and operations" },
  { key: "PRINCIPAL", name: "Principal", nameAr: "مدير المدرسة التنفيذي", description: "Academic and administrative supervision" },
  { key: "VICE_PRINCIPAL", name: "Vice Principal", nameAr: "وكيل المدرسة", description: "What the principal has, without message review, HR and audit" },
  { key: "EXAM_OFFICER", name: "Exam Officer", nameAr: "مسؤول الاختبارات", description: "All exams and the question bank; not grading" },
  { key: "COUNSELOR", name: "Counselor", nameAr: "المرشد الطلابي", description: "Read-only guidance view; no health, no money, no concerns" },
  { key: "ACADEMIC_MANAGER", name: "Academic Manager", nameAr: "المدير الأكاديمي", description: "Curriculum and academic management" },
  { key: "TEACHER", name: "Teacher", nameAr: "معلم", description: "Classes, lessons, attendance, grading" },
  { key: "STUDENT", name: "Student", nameAr: "طالب", description: "Courses, homework, exams, results" },
  { key: "PARENT", name: "Parent / Guardian", nameAr: "ولي أمر", description: "Children progress, attendance, payments" },
  { key: "ACCOUNTANT", name: "Accountant", nameAr: "محاسب", description: "Fees, invoices, expenses, financial reports" },
  { key: "ADMISSION_OFFICER", name: "Admission Officer", nameAr: "مسؤول القبول", description: "Applications and enrollment" },
  { key: "HR_MANAGER", name: "HR Manager", nameAr: "مدير الموارد البشرية", description: "Staff and payroll" },
  { key: "LIBRARIAN", name: "Librarian", nameAr: "أمين المكتبة", description: "Books and library operations" },
  { key: "HEALTH_OFFICER", name: "Health Officer / School Nurse", nameAr: "مسؤول الصحة / الممرض المدرسي", description: "Student health card: blood type and medical notes" },
  { key: "WELFARE_OFFICER", name: "Student Welfare Officer", nameAr: "مسؤول رعاية الطلاب", description: "Receives and handles reported concerns" },
  { key: "IT_SUPPORT", name: "IT Support", nameAr: "الدعم الفني", description: "Users, permissions, monitoring" },
]

/** Role -> permission keys. "*" means all permissions (Super Administrator). */
export const ROLE_PERMISSIONS: Record<string, string[] | "*"> = {
  SUPER_ADMIN: "*",
  SCHOOL_ADMIN: [
    "dashboard:read",
    "students:read", "students:create", "students:update", "students:delete", "students:export",
    "guardians:read", "guardians:manage",
    "admissions:read", "admissions:manage", "documents:manage",
    "discipline:read", "discipline:manage",
    "staff:read", "staff:create", "staff:update", "staff:delete",
    "academic:read", "academic:manage",
    "live:read", "live:manage", "classes:read", "classes:manage",
    "subjects:read", "subjects:manage", "timetable:read", "timetable:manage",
    "exams:read", "grades:read", "grades:manage",
    "attendance:read", "attendance:mark", "attendance:approve", "attendance:export",
    "finance:read", "finance:manage", "finance:approve", "finance:export",
    "library:read", "library:manage", "transport:read", "transport:manage",
    "hr:read", "hr:manage",
    "notify:read", "notify:send", "integrations:manage", "webhooks:read", "webhooks:manage",
    "messages:review",
    "announcements:read", "announcements:manage", "calendar:read", "calendar:manage",
    "reports:read", "users:read", "users:create", "users:update", "users:delete",
    "roles:read", "settings:read", "settings:manage", "audit:read",
  ],
  PRINCIPAL: [
    "dashboard:read",
    "students:read", "students:export", "guardians:read", "staff:read",
    "admissions:read", "discipline:read", "discipline:manage",
    "academic:read", "classes:read", "subjects:read", "timetable:read",
    "live:read", "live:manage",
    "exams:read", "grades:read", "attendance:read", "attendance:approve", "attendance:export",
    "library:read", "transport:read", "hr:read",
    "notify:read", "notify:send",
    "messages:review",
    "announcements:read", "announcements:manage", "calendar:read", "calendar:manage",
    "reports:read", "audit:read",
  ],
  // U5: VICE_PRINCIPAL = what the principal has, WITHOUT messages:review,
  // hr:read and audit:read. NOT a stand-in in the concern rules (those know
  // PRINCIPAL and stay so).
  VICE_PRINCIPAL: [
    "dashboard:read",
    "students:read", "students:export", "guardians:read", "staff:read",
    "admissions:read", "discipline:read", "discipline:manage",
    "academic:read", "classes:read", "subjects:read", "timetable:read",
    "live:read", "live:manage",
    "exams:read", "grades:read", "attendance:read", "attendance:approve", "attendance:export",
    "library:read", "transport:read",
    "notify:read", "notify:send",
    "announcements:read", "announcements:manage", "calendar:read", "calendar:manage",
    "reports:read",
  ],
  // U5: EXAM_OFFICER — all exams and the whole question bank, not only own
  // classes. NOT exams:grade and NOT grades:manage.
  EXAM_OFFICER: [
    "dashboard:read",
    "students:read", "classes:read", "subjects:read", "timetable:read",
    "grades:read", "announcements:read", "calendar:read",
    "exams:read", "exams:manage",
    "questions:read", "questions:manage",
  ],
  // U5: COUNSELOR — read-only guidance view. No health data, no money, no
  // concerns (those go to the named welfare officer), no change of anything.
  COUNSELOR: [
    "dashboard:read",
    "students:read", "guardians:read", "classes:read", "timetable:read",
    "attendance:read", "grades:read", "discipline:read",
    "announcements:read", "calendar:read",
  ],
  ACADEMIC_MANAGER: [
    "dashboard:read",
    "students:read", "guardians:read", "staff:read",
    "admissions:read", "discipline:read",
    "academic:read", "academic:manage", "classes:read", "classes:manage",
    "subjects:read", "subjects:manage", "timetable:read", "timetable:manage",
    "exams:read", "exams:manage", "grades:read", "grades:manage",
    "live:read", "live:manage",
    "assignments:read", "assignments:manage",
    "attendance:read", "attendance:export",
    "library:read", "transport:read",
    "notify:read", "notify:send",
    "announcements:read", "calendar:read", "calendar:manage", "reports:read",
  ],
  TEACHER: [
    "dashboard:read",
    "students:read", "guardians:read", "classes:read", "timetable:read",
    "discipline:read", "discipline:manage",
    "attendance:read", "attendance:mark",
    "assignments:read", "assignments:manage", "assignments:grade",
    "exams:read", "exams:grade", "grades:read", "grades:manage",
    "lms:read", "lms:manage",
    "live:read", "live:manage",
    "announcements:read", "calendar:read",
  ],
  STUDENT: [
    "dashboard:read",
    "assignments:read", "exams:read", "grades:read",
    "lms:read", "announcements:read", "calendar:read",
  ],
  PARENT: [
    "dashboard:read",
    "students:read", "attendance:read", "grades:read", "finance:read",
    "announcements:read", "calendar:read",
  ],
  ACCOUNTANT: [
    "dashboard:read",
    "students:read", "finance:read", "finance:manage", "finance:export",
    "transport:read", "notify:read", "notify:send", "reports:read",
  ],
  ADMISSION_OFFICER: [
    "dashboard:read",
    "students:read", "students:create", "students:update",
    "guardians:read", "guardians:manage",
    "admissions:read", "admissions:manage", "documents:manage",
    "reports:read", "announcements:read",
  ],
  HR_MANAGER: [
    "dashboard:read",
    "staff:read", "staff:create", "staff:update", "staff:delete",
    "hr:read", "hr:manage", "notify:read", "notify:send", "reports:read", "announcements:read",
  ],
  LIBRARIAN: [
    "dashboard:read",
    "students:read", "library:read", "library:manage", "reports:read", "announcements:read",
  ],
  HEALTH_OFFICER: [
    "dashboard:read",
    "students:read", "health:read", "health:manage",
  ],
  // K1: the welfare officer handles reported concerns. READING a concern is
  // decided by WHO the school named (School.welfareOfficerUserId /
  // welfareBackupUserId), never by this role alone — see src/lib/concern-access.
  WELFARE_OFFICER: [
    "dashboard:read", "students:read", "guardians:read", "concerns:manage",
  ],
  IT_SUPPORT: [
    "dashboard:read",
    "users:read", "users:create", "users:update", "users:delete",
    "roles:read", "settings:read", "audit:read", "announcements:read",
  ],
}

/**
 * Role keys -> permission keys. Shared by the login route and by guard()
 * (which re-derives permissions from CURRENT role assignments on every
 * request, so a revoked role stops working immediately, not at next login).
 */
export function resolveRolePerms(roleKeys: string[]): string[] {
  const perms = new Set<string>()
  for (const key of roleKeys) {
    const def = ROLE_PERMISSIONS[key]
    if (def === "*") return ["*"]
    for (const p of def ?? []) perms.add(p)
  }
  return Array.from(perms)
}

export function hasPermission(perms: string[], key: string): boolean {
  if (!perms || perms.length === 0) return false
  if (perms.includes("*")) return true
  if (perms.includes(key)) return true
  // module-level wildcard support e.g. "students:*"
  const [module] = key.split(":")
  return perms.includes(`${module}:*`)
}

export function hasAnyPermission(perms: string[], keys: string[]): boolean {
  return keys.some((k) => hasPermission(perms, k))
}

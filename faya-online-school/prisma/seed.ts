/**
 * FAYA-Online-School seed script.
 * Creates the multi-school structure, RBAC catalog, demo users for every role,
 * academic structure, people, attendance history, grades, finance and
 * communication data. Deterministic (seeded RNG) so re-runs are comparable.
 *
 * Run: npx tsx prisma/seed.ts
 */
import { PrismaClient } from "@prisma/client"
import bcrypt from "bcryptjs"
import { newJitsiRoomUrl } from "../src/lib/live"

const db = new PrismaClient()

// ---------------------------------------------------------------- utilities
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(20261222)
const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)]
const weighted = () => {
  const r = rand()
  if (r < 0.85) return "PRESENT"
  if (r < 0.93) return "LATE"
  if (r < 0.98) return "ABSENT"
  return "EXCUSED"
}
const daysAgo = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  d.setHours(8, 0, 0, 0)
  return d
}
const daysAhead = (n: number, h = 9) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  d.setHours(h, 0, 0, 0)
  return d
}

const DEMO_PASSWORD = "Faya@2026"

// ---------------------------------------------------------------- wipe (FK order)
async function wipe() {
  const tables = [
    "paymentIntent", "liveSession", "pushSubscription",
    "webhookDelivery", "webhookSubscription",
    "notificationDelivery", "messageTemplate",
    "payslip", "payrollRun", "leaveRequest", "employeeAttendance",
    "bookLoan", "book", "studentTransport", "transportRoute", "vehicle",
    "examResult", "examQuestion", "exam", "questionBank",
    "reportCard", "gradeRecord",
    "submission", "assignment", "lesson", "course",
    "attendanceRecord", "attendanceSession",
    "studentDocument", "disciplineRecord",
    "permissionRequest", "appointment", // phase 5: portal requests (before student/employee/user wipe for FK order)
    "refund", "feeStructure", // phase 7 extras (before payment / grade levels for FK order)
    "payment", "invoiceItem", "invoice", "expense", "scholarship", "feeType",
    "message", "notification", "announcement", "event",
    "timetableSlot", "classSubject",
    "admissionApplication",
    "enrollment", "studentGuardian", "student",
    "employee", "guardian",
    "classRoom", "subject", "gradeLevel", "term", "academicYear",
    "loginAttempt", "auditLog",
    "userRole", "rolePermission", "user", "role", "permission",
    "setting", "department", "branch", "school",
  ] as const
  for (const t of tables) {
    // @ts-expect-error dynamic model delegate access
    await db[t].deleteMany()
  }
}

// ---------------------------------------------------------------- catalog data
const PERMISSIONS = [
  ["dashboard:read", "View dashboard", "عرض لوحة التحكم", "dashboard"],
  ["students:read", "View students", "عرض الطلاب", "students"],
  ["students:create", "Create students", "إضافة طلاب", "students"],
  ["students:update", "Edit students", "تعديل الطلاب", "students"],
  ["students:delete", "Delete students", "حذف الطلاب", "students"],
  ["students:export", "Export students", "تصدير الطلاب", "students"],
  ["guardians:read", "View guardians", "عرض أولياء الأمور", "students"],
  ["guardians:manage", "Manage guardians", "إدارة أولياء الأمور", "students"],
  ["admissions:read", "View admissions", "عرض الطلبات التسجيل", "students"],
  ["admissions:manage", "Manage admissions", "إدارة الطلبات التسجيل", "students"],
  ["documents:manage", "Manage student documents", "إدارة مستندات الطلاب", "students"],
  ["discipline:read", "View discipline records", "عرض السجلات السلوكية", "students"],
  ["discipline:manage", "Manage discipline records", "إدارة السجلات السلوكية", "students"],
  ["staff:read", "View staff", "عرض الموظفين", "staff"],
  ["staff:create", "Create staff", "إضافة موظفين", "staff"],
  ["staff:update", "Edit staff", "تعديل الموظفين", "staff"],
  ["staff:delete", "Delete staff", "حذف الموظفين", "staff"],
  ["hr:read", "View HR", "عرض الموارد البشرية", "staff"],
  ["hr:manage", "Manage HR", "إدارة الموارد البشرية", "staff"],
  ["academic:read", "View academic setup", "عرض الإعداد الأكاديمي", "academics"],
  ["live:read", "View live sessions", "عرض الحصص المباشرة", "academics"],
  ["live:manage", "Manage live sessions", "إدارة الحصص المباشرة", "academics"],
  ["academic:manage", "Manage academic setup", "إدارة الإعداد الأكاديمي", "academics"],
  ["classes:read", "View classes", "عرض الصفوف", "academics"],
  ["classes:manage", "Manage classes", "إدارة الصفوف", "academics"],
  ["subjects:read", "View subjects", "عرض المواد", "academics"],
  ["subjects:manage", "Manage subjects", "إدارة المواد", "academics"],
  ["timetable:read", "View timetable", "عرض الجدول", "academics"],
  ["timetable:manage", "Manage timetable", "إدارة الجدول", "academics"],
  ["exams:read", "View exams", "عرض الاختبارات", "academics"],
  ["exams:manage", "Manage exams", "إدارة الاختبارات", "academics"],
  ["exams:grade", "Grade exams", "رصد درجات الاختبارات", "academics"],
  ["grades:read", "View grades", "عرض الدرجات", "academics"],
  ["grades:manage", "Manage grades", "إدارة الدرجات", "academics"],
  ["attendance:read", "View attendance", "عرض الحضور", "attendance"],
  ["attendance:mark", "Mark attendance", "رصد الحضور", "attendance"],
  ["attendance:approve", "Approve absences", "اعتماد الإذن بالغياب", "attendance"],
  ["attendance:export", "Export attendance", "تصدير الحضور", "attendance"],
  ["assignments:read", "View assignments", "عرض الواجبات", "learning"],
  ["assignments:manage", "Manage assignments", "إدارة الواجبات", "learning"],
  ["assignments:grade", "Grade assignments", "تصحيح الواجبات", "learning"],
  ["lms:read", "View courses", "عرض المقررات", "learning"],
  ["lms:manage", "Manage courses", "إدارة المقررات", "learning"],
  ["finance:read", "View finance", "عرض المالية", "finance"],
  ["finance:manage", "Manage finance", "إدارة المالية", "finance"],
  ["finance:export", "Export finance", "تصدير المالية", "finance"],
  ["library:read", "View library", "عرض المكتبة", "operations"],
  ["library:manage", "Manage library", "إدارة المكتبة", "operations"],
  ["transport:read", "View transportation", "عرض النقل المدرسي", "operations"],
  ["transport:manage", "Manage transportation", "إدارة النقل المدرسي", "operations"],
  ["notify:read", "View notification center", "عرض مركز الإشعارات", "integrations"],
  ["notify:send", "Send notifications", "إرسال الإشعارات", "integrations"],
  ["integrations:manage", "Manage integrations", "إدارة التكاملات", "integrations"],
  ["webhooks:read", "View webhooks", "عرض خطافات الويب", "integrations"],
  ["webhooks:manage", "Manage webhooks", "إدارة خطافات الويب", "integrations"],
  ["announcements:read", "View announcements", "عرض الإعلانات", "communication"],
  ["announcements:manage", "Manage announcements", "إدارة الإعلانات", "communication"],
  ["calendar:read", "View calendar", "عرض التقويم", "communication"],
  ["calendar:manage", "Manage calendar", "إدارة التقويم", "communication"],
  ["reports:read", "View reports", "عرض التقارير", "administration"],
  ["users:read", "View users", "عرض المستخدمين", "administration"],
  ["users:create", "Create users", "إضافة مستخدمين", "administration"],
  ["users:update", "Edit users", "تعديل المستخدمين", "administration"],
  ["users:delete", "Delete users", "حذف المستخدمين", "administration"],
  ["roles:read", "View roles", "عرض الأدوار", "administration"],
  ["roles:manage", "Manage roles", "إدارة الأدوار", "administration"],
  ["settings:read", "View settings", "عرض الإعدادات", "administration"],
  ["settings:manage", "Manage settings", "إدارة الإعدادات", "administration"],
  ["audit:read", "View audit log", "عرض سجل التدقيق", "administration"],
] as const

const ROLE_PERMISSIONS: Record<string, string[] | "*"> = {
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
    "finance:read", "finance:manage", "finance:export",
    "library:read", "library:manage", "transport:read", "transport:manage",
    "hr:read", "hr:manage",
    "notify:read", "notify:send", "integrations:manage", "webhooks:read", "webhooks:manage",
    "announcements:read", "announcements:manage", "calendar:read", "calendar:manage",
    "reports:read", "users:read", "users:create", "users:update", "users:delete",
    "roles:read", "settings:read", "settings:manage", "audit:read",
  ],
  PRINCIPAL: [
    "dashboard:read", "students:read", "students:export", "guardians:read", "staff:read",
    "admissions:read", "discipline:read", "discipline:manage",
    "academic:read", "classes:read", "subjects:read", "timetable:read",
    "live:read", "live:manage",
    "exams:read", "grades:read", "attendance:read", "attendance:approve", "attendance:export",
    "library:read", "transport:read", "hr:read",
    "notify:read", "notify:send",
    "announcements:read", "announcements:manage", "calendar:read", "calendar:manage",
    "reports:read", "audit:read",
  ],
  ACADEMIC_MANAGER: [
    "dashboard:read", "students:read", "guardians:read", "staff:read",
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
    "dashboard:read", "students:read", "guardians:read", "classes:read", "timetable:read",
    "discipline:read", "discipline:manage",
    "attendance:read", "attendance:mark",
    "assignments:read", "assignments:manage", "assignments:grade",
    "exams:read", "exams:grade", "grades:read", "grades:manage",
    "lms:read", "lms:manage",
    "live:read", "live:manage",
    "announcements:read", "calendar:read",
  ],
  STUDENT: ["dashboard:read", "assignments:read", "exams:read", "grades:read", "lms:read", "announcements:read", "calendar:read"],
  PARENT: ["dashboard:read", "students:read", "attendance:read", "grades:read", "finance:read", "announcements:read", "calendar:read"],
  ACCOUNTANT: ["dashboard:read", "students:read", "finance:read", "finance:manage", "finance:export", "transport:read", "notify:read", "notify:send", "reports:read"],
  ADMISSION_OFFICER: ["dashboard:read", "students:read", "students:create", "students:update", "guardians:read", "guardians:manage", "admissions:read", "admissions:manage", "documents:manage", "reports:read", "announcements:read"],
  HR_MANAGER: ["dashboard:read", "staff:read", "staff:create", "staff:update", "staff:delete", "hr:read", "hr:manage", "notify:read", "notify:send", "reports:read", "announcements:read"],
  LIBRARIAN: ["dashboard:read", "students:read", "library:read", "library:manage", "reports:read", "announcements:read"],
  IT_SUPPORT: ["dashboard:read", "users:read", "users:create", "users:update", "users:delete", "roles:read", "settings:read", "audit:read", "announcements:read"],
}

const ROLES: [string, string, string, string?][] = [
  ["SUPER_ADMIN", "Super Administrator", "مدير النظام", "Full platform control"],
  ["SCHOOL_ADMIN", "School Administrator", "مدير المدرسة", "School configuration and operations"],
  ["PRINCIPAL", "Principal", "مدير المدرسة التنفيذي", "Academic and administrative supervision"],
  ["ACADEMIC_MANAGER", "Academic Manager", "المدير الأكاديمي", "Curriculum and academic management"],
  ["TEACHER", "Teacher", "معلم", "Classes, lessons, attendance, grading"],
  ["STUDENT", "Student", "طالب", "Courses, homework, exams, results"],
  ["PARENT", "Parent / Guardian", "ولي أمر", "Children progress, attendance, payments"],
  ["ACCOUNTANT", "Accountant", "محاسب", "Fees, invoices, expenses, financial reports"],
  ["ADMISSION_OFFICER", "Admission Officer", "مسؤول القبول", "Applications and enrollment"],
  ["HR_MANAGER", "HR Manager", "مدير الموارد البشرية", "Staff and payroll"],
  ["LIBRARIAN", "Librarian", "أمين المكتبة", "Books and library operations"],
  ["IT_SUPPORT", "IT Support", "الدعم الفني", "Users, permissions, monitoring"],
]

const USERS: [string, string, string, string, string][] = [
  ["superadmin@faya.school", "Platform Owner", "مالك المنصة", "SUPER_ADMIN", "it"],
  ["admin@faya.school", "School Administrator", "مدير المدرسة", "SCHOOL_ADMIN", "admin"],
  ["principal@faya.school", "Ahmed Al-Sabri", "أحمد الصبري", "PRINCIPAL", "principal"],
  ["academic@faya.school", "Nadia Al-Hamdani", "نادية الهمداني", "ACADEMIC_MANAGER", "academic"],
  ["teacher@faya.school", "Sara Ahmed", "سارة أحمد", "TEACHER", "teacher"],
  ["student@faya.school", "Omar Ali", "عمر علي", "STUDENT", "student"],
  ["parent@faya.school", "Khalid Mohammed", "خالد محمد", "PARENT", "parent"],
  ["accountant@faya.school", "Fuad Nasser", "فؤاد ناصر", "ACCOUNTANT", "accountant"],
  ["admission@faya.school", "Hana Qassem", "هناء قاسم", "ADMISSION_OFFICER", "admission"],
  ["hr@faya.school", "Maha Saleh", "مها صالح", "HR_MANAGER", "hr"],
  ["librarian@faya.school", "Yusuf Ali", "يوسف علي", "LIBRARIAN", "librarian"],
  ["itsupport@faya.school", "Tariq Idris", "طارق إدريس", "IT_SUPPORT", "it"],
]

const TEACHERS: [string, string, string][] = [
  ["Sara Ahmed", "سارة أحمد", "English"],
  ["Ahmed Al-Maqtri", "أحمد المقطري", "Arabic"],
  ["Samia Al-Ariqi", "سامية العريقي", "Mathematics"],
  ["Abdullah Al-Shami", "عبدالله الشامي", "Science"],
  ["Reem Al-Hakimi", "ريم الحكيمي", "Islamic Studies"],
  ["Layla Al-Junaid", "ليلى الجنيد", "Social Studies"],
  ["Mohammed Al-Sharabi", "محمد الشرعبي", "Computer Science"],
  ["Iman Al-Bakri", "إيمان البكري", "Art"],
]

const SUBJECTS: [string, string, string, number][] = [
  ["AR", "Arabic", "اللغة العربية", 6],
  ["EN", "English", "اللغة الإنجليزية", 5],
  ["MA", "Mathematics", "الرياضيات", 5],
  ["SC", "Science", "العلوم", 4],
  ["IS", "Islamic Studies", "الدراسات الإسلامية", 3],
  ["SO", "Social Studies", "الدراسات الاجتماعية", 3],
  ["CS", "Computer Science", "علوم الحاسب", 2],
  ["AR", "Art", "الفنون", 2],
  ["PE", "Physical Education", "التربية البدنية", 2],
]

const STUDENT_NAMES: [string, string, "MALE" | "FEMALE"][] = [
  ["Omar Ali", "عمر علي", "MALE"],
  ["Yasmin Khalid", "ياسمين خالد", "FEMALE"],
  ["Yousef Mohammed", "يوسف محمد", "MALE"],
  ["Mariam Ahmed", "مريم أحمد", "FEMALE"],
  ["Adam Saleh", "آدم صالح", "MALE"],
  ["Salma Nasser", "سلمى ناصر", "FEMALE"],
  ["Zaid Fadl", "زيد فضل", "MALE"],
  ["Huda Abbas", "هدى عباس", "FEMALE"],
  ["Karrar Hassan", "كرار حسن", "MALE"],
  ["Rahaf Ammar", "رهف عمار", "FEMALE"],
  ["Anas Zaid", "أنس زايد", "MALE"],
  ["Lujain Tariq", "لجين طارق", "FEMALE"],
  ["Basel Omar", "باسل عمر", "MALE"],
  ["Shaima Adel", "شيماء عادل", "FEMALE"],
  ["Hamza Fares", "حمزة فارس", "MALE"],
  ["Rania Sameer", "رانيا سمير", "FEMALE"],
  ["Waleed Munir", "وليد منير", "MALE"],
  ["Aya Waseem", "آيا وسيم", "FEMALE"],
  ["Turki Hazem", "تركي حازم", "MALE"],
  ["Noor Saif", "نور سيف", "FEMALE"],
  ["Marwan Hazaa", "مروان حظاء", "MALE"],
  ["Donia Rashid", "دنيا راشد", "FEMALE"],
  ["Sadiq Jamal", "صادق جمال", "MALE"],
  ["Rehab Ghassan", "رجح غسان", "FEMALE"],
  ["Amjad Nabil", "أمجد نبيل", "MALE"],
  ["Tasnim Sabri", "تسنيم صبري", "FEMALE"],
  ["Fahad Ayman", "فهد أيمن", "MALE"],
  ["Mai Shukri", "مي شكري", "FEMALE"],
  ["Riyadh Fathi", "رياض فتحي", "MALE"],
  ["Bushra Salem", "بشرى سالم", "FEMALE"],
  ["Hassan Muneer", "حسن منير", "MALE"],
  ["Alaa Mutahar", "علاء مطهر", "MALE"],
  ["Eman Qaed", "إيمان قائد", "FEMALE"],
  ["Loai Kamal", "لؤي كمال", "MALE"],
  ["Saba Ali", "صبا علي", "FEMALE"],
  ["Mazen Jalal", "مازن جلال", "MALE"],
  ["Tala Wajdi", "تلا وجدي", "FEMALE"],
  ["Rami Fouad", "رامي فؤاد", "MALE"],
  ["Wafa Abdulrahman", "وفاء عبدالرحمن", "FEMALE"],
  ["Sufyan Basem", "سفيان باسم", "MALE"],
]

async function main() {
  console.log("Seeding FAYA-Online-School ...")
  await wipe()

  // ---------------------------------------------------------- school & org
  const school = await db.school.create({
    data: {
      name: "FAYA Online School",
      nameAr: "مدرسة فايا الإلكترونية",
      code: "FAYA-HQ",
      timezone: "Asia/Aden",
      defaultLocale: "en",
      email: "info@faya.school",
      phone: "+967-1-234567",
      address: "Hadda St., Sana'a, Yemen",
      addressAr: "شارع حدة، صنعاء، اليمن",
    },
  })

  const [mainBranch, adenBranch] = await Promise.all([
    db.branch.create({ data: { schoolId: school.id, name: "Main Campus", nameAr: "الحرم الرئيسي", code: "MAIN", address: "Hadda St., Sana'a", phone: "+967-1-234567" } }),
    db.branch.create({ data: { schoolId: school.id, name: "Aden Branch", nameAr: "فرع عدن", code: "ADEN", address: "Khor Maksar, Aden", phone: "+967-2-765432" } }),
  ])

  const departments = await Promise.all(
    (
      [
        ["Academic Affairs", "الشؤون الأكاديمية"],
        ["Administration", "الإدارة"],
        ["Finance", "الشؤون المالية"],
        ["IT", "تقنية المعلومات"],
        ["Library", "المكتبة"],
      ] as const
    ).map(([name, nameAr]) => db.department.create({ data: { schoolId: school.id, name, nameAr } }))
  )
  const deptByName = Object.fromEntries(departments.map((d) => [d.name, d.id]))

  // ---------------------------------------------------------- RBAC
  const permRecords = await Promise.all(
    PERMISSIONS.map(([key, name, nameAr, category]) =>
      db.permission.create({ data: { key, name, nameAr, category } })
    )
  )
  const permByKey = Object.fromEntries(permRecords.map((p) => [p.key, p.id]))

  const roleRecords = await Promise.all(
    ROLES.map(([key, name, nameAr, description]) =>
      db.role.create({ data: { key, name, nameAr, description, isSystem: true } })
    )
  )
  const roleByKey = Object.fromEntries(roleRecords.map((r) => [r.key, r.id]))

  const rolePermData: { roleId: string; permissionId: string }[] = []
  for (const [roleKey, perms] of Object.entries(ROLE_PERMISSIONS)) {
    if (perms === "*") continue
    for (const pk of perms) {
      if (permByKey[pk]) rolePermData.push({ roleId: roleByKey[roleKey], permissionId: permByKey[pk] })
    }
  }
  await db.rolePermission.createMany({ data: rolePermData })

  // ---------------------------------------------------------- users
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10)
  const userRecords = await Promise.all(
    USERS.map(([email, fullName, fullNameAr, roleKey, tag]) =>
      db.user.create({
        data: {
          email,
          passwordHash,
          fullName,
          fullNameAr,
          locale: tag === "teacher" || tag === "parent" ? "ar" : "en",
          roles: { create: { roleId: roleByKey[roleKey] } },
        },
      })
    )
  )
  const userByEmail = Object.fromEntries(userRecords.map((u) => [u.email, u]))

  // ---------------------------------------------------------- academic year
  const thisYear = new Date().getFullYear()
  const ayStart = new Date(thisYear, 7, 30) // Aug 30
  const ayEnd = new Date(thisYear + 1, 5, 30) // Jun 30
  const activeYear = await db.academicYear.create({
    data: { schoolId: school.id, name: `${thisYear}-${thisYear + 1}`, nameAr: `${thisYear}-${thisYear + 1}`, startDate: ayStart, endDate: ayEnd, isActive: true },
  })
  const term1 = await db.term.create({
    data: { academicYearId: activeYear.id, name: "Term 1", nameAr: "الدور الأول", startDate: new Date(thisYear, 7, 30), endDate: new Date(thisYear, 11, 15), isActive: true },
  })
  await db.term.create({
    data: { academicYearId: activeYear.id, name: "Term 2", nameAr: "الدور الثاني", startDate: new Date(thisYear + 1, 0, 10), endDate: new Date(thisYear + 1, 5, 30), isActive: false },
  })

  // ---------------------------------------------------------- grade levels
  const gradeLevels = await Promise.all(
    Array.from({ length: 12 }, (_, i) => i + 1).map((level) =>
      db.gradeLevel.create({
        data: {
          schoolId: school.id,
          name: `Grade ${level}`,
          nameAr: `الصف ${level}`,
          level,
          stage: level <= 6 ? "PRIMARY" : level <= 9 ? "MIDDLE" : "SECONDARY",
        },
      })
    )
  )
  const levelByNum = Object.fromEntries(gradeLevels.map((g) => [g.level, g.id]))

  // ---------------------------------------------------------- subjects
  // code AR duplicated for Arabic-language/Art -> use unique codes
  const subjectDefs = [
    ["AR", "Arabic", "اللغة العربية", 6],
    ["EN", "English", "اللغة الإنجليزية", 5],
    ["MA", "Mathematics", "الرياضيات", 5],
    ["SC", "Science", "العلوم", 4],
    ["IS", "Islamic Studies", "الدراسات الإسلامية", 3],
    ["SO", "Social Studies", "الدراسات الاجتماعية", 3],
    ["CS", "Computer Science", "علوم الحاسب", 2],
    ["ART", "Art", "الفنون", 2],
    ["PE", "Physical Education", "التربية البدنية", 2],
  ] as const
  const subjects = await Promise.all(
    subjectDefs.map(([code, name, nameAr, weeklyHours]) =>
      db.subject.create({ data: { schoolId: school.id, code, name, nameAr, weeklyHours } })
    )
  )
  const subjByCode = Object.fromEntries(subjects.map((s) => [s.code, s]))

  // ---------------------------------------------------------- employees
  const staffDefs: [string, string, string, string, string, boolean, string][] = [
    ["FAYA-EMP-0001", "Ahmed Al-Sabri", "أحمد الصبري", "Principal", "Administration", false, "principal@faya.school"],
    ["FAYA-EMP-0002", "Nadia Al-Hamdani", "نادية الهمداني", "Academic Manager", "Academic Affairs", false, "academic@faya.school"],
    ["FAYA-EMP-0003", "Sara Ahmed", "سارة أحمد", "Teacher", "Academic Affairs", true, "teacher@faya.school"],
    ["FAYA-EMP-0004", "Ahmed Al-Maqtri", "أحمد المقطري", "Teacher", "Academic Affairs", true, ""],
    ["FAYA-EMP-0005", "Samia Al-Ariqi", "سامية العريقي", "Teacher", "Academic Affairs", true, ""],
    ["FAYA-EMP-0006", "Abdullah Al-Shami", "عبدالله الشامي", "Teacher", "Academic Affairs", true, ""],
    ["FAYA-EMP-0007", "Reem Al-Hakimi", "ريم الحكيمي", "Teacher", "Academic Affairs", true, ""],
    ["FAYA-EMP-0008", "Layla Al-Junaid", "ليلى الجنيد", "Teacher", "Academic Affairs", true, ""],
    ["FAYA-EMP-0009", "Mohammed Al-Sharabi", "محمد الشرعبي", "Teacher", "Academic Affairs", true, ""],
    ["FAYA-EMP-0010", "Iman Al-Bakri", "إيمان البكري", "Teacher", "Academic Affairs", true, ""],
    ["FAYA-EMP-0011", "Fuad Nasser", "فؤاد ناصر", "Accountant", "Finance", false, "accountant@faya.school"],
    ["FAYA-EMP-0012", "Hana Qassem", "هناء قاسم", "Admission Officer", "Administration", false, "admission@faya.school"],
    ["FAYA-EMP-0013", "Maha Saleh", "مها صالح", "HR Manager", "Administration", false, "hr@faya.school"],
    ["FAYA-EMP-0014", "Yusuf Ali", "يوسف علي", "Librarian", "Library", false, "librarian@faya.school"],
    ["FAYA-EMP-0015", "Tariq Idris", "طارق إدريس", "IT Technician", "IT", false, "itsupport@faya.school"],
  ]

  const employees = [] as { id: string; fullName: string; specialization: string; isTeacher: boolean; userId: string | null }[]
  let empIdx = 0
  for (const [employeeNo, fullName, fullNameAr, position, department, isTeacher, email] of staffDefs) {
    const userId = email ? userByEmail[email]?.id : null
    const emp = await db.employee.create({
      data: {
        schoolId: school.id,
        branchId: mainBranch.id,
        userId,
        employeeNo,
        fullName,
        fullNameAr,
        position,
        departmentId: deptByName[department],
        qualification: isTeacher ? "Bachelor of Education" : "Bachelor Degree",
        specialization: isTeacher ? TEACHERS[empIdx - 2]?.[2] ?? "General" : null,
        hireDate: daysAgo(400 + empIdx * 30),
        email: email || null,
        phone: `+9677${String(11000000 + empIdx * 13579).slice(0, 8)}`,
        gender: ["Reem", "Samia", "Layla", "Iman", "Nadia", "Maha", "Hana", "Sara"].some((n) => fullName.includes(n)) ? "FEMALE" : "MALE",
        isTeacher,
      },
    })
    employees.push({ id: emp.id, fullName, specialization: emp.specialization ?? "", isTeacher, userId: userId ?? null })
    empIdx++
  }
  const teachers = employees.filter((e) => e.isTeacher)
  const principal = employees[0]

  // ---------------------------------------------------------- classes
  const classDefs: [number, string, string][] = [
    [1, "A", "أ"],
    [1, "B", "ب"],
    [2, "A", "أ"],
    [3, "A", "أ"],
    [4, "A", "أ"],
    [5, "A", "أ"],
    [7, "A", "أ"],
    [10, "A", "أ"],
  ]
  const classes: { id: string; level: number; name: string; nameAr: string; section: string }[] = []
  for (const [level, section, sectionAr] of classDefs) {
    const gl = gradeLevels.find((g) => g.level === level)!
    const cls = await db.classRoom.create({
      data: {
        schoolId: school.id,
        branchId: mainBranch.id,
        academicYearId: activeYear.id,
        gradeLevelId: gl.id,
        name: `Grade ${level} - ${section}`,
        nameAr: `الصف ${level} - ${sectionAr}`,
        section,
        capacity: 30,
        homeroomTeacherId: teachers[(level + section.charCodeAt(0)) % teachers.length].id,
      },
    })
    classes.push({ id: cls.id, level, name: cls.name, nameAr: cls.nameAr, section })
  }

  // class subjects + timetable (light)
  const coreSubjects = ["AR", "EN", "MA", "SC", "IS", "SO", "CS"]
  for (const cls of classes) {
    const assigned = coreSubjects.slice(0, cls.level >= 7 ? 7 : 6)
    for (const code of assigned) {
      const teacher = teachers.find((t) => t.specialization === code) ?? pick(teachers)
      const cs = await db.classSubject.create({
        data: { classRoomId: cls.id, subjectId: subjByCode[code].id, teacherId: teacher.id },
      })
      await db.timetableSlot.create({
        data: { classRoomId: cls.id, classSubjectId: cs.id, dayOfWeek: 1 + Math.floor(rand() * 5), startTime: "08:00", endTime: "09:30", room: `R-${cls.level}${cls.section}` },
      })
    }
  }

  // ---------------------------------------------------------- students & guardians
  const guardianNames: [string, string][] = [
    ["Khalid Mohammed", "خالد محمد"],
    ["Sami Abdullah", "سامي عبدالله"],
    ["Faisal Nagi", "فيصل ناجي"],
    ["Nabil Haitham", "نبيل هيثم"],
    ["Waseem Gamal", "وسيم جمال"],
    ["Ossama Yahya", "أسامة يحيى"],
    ["Adnan Sharaf", "عدنان شرف"],
    ["Jamal Ezziddin", "جمال عز الدين"],
    ["Marwan Qasem", "مروان قاسم"],
    ["Ziyad Hatem", "زياد حاتم"],
  ]
  const guardians = await Promise.all(
    guardianNames.map(([fullName, fullNameAr], i) =>
      db.guardian.create({
        data: {
          userId: i === 0 ? userByEmail["parent@faya.school"].id : null,
          fullName,
          fullNameAr,
          relationship: "FATHER",
          phone: `+9677${String(71000000 + i * 987654).slice(0, 8)}`,
          email: i === 0 ? "parent@faya.school" : null,
          occupation: pick(["Engineer", "Teacher", "Trader", "Doctor", "Accountant"]),
        },
      })
    )
  )

  const students = []
  for (let i = 0; i < STUDENT_NAMES.length; i++) {
    const [fullName, fullNameAr, gender] = STUDENT_NAMES[i]
    const cls = classes[i % classes.length]
    const studentNo = `FAYA-STU-${String(i + 1).padStart(4, "0")}`
    const userId = i === 0 ? userByEmail["student@faya.school"].id : null
    const status = i >= STUDENT_NAMES.length - 2 ? "APPLICANT" : "ACTIVE"
    const st = await db.student.create({
      data: {
        schoolId: school.id,
        studentNo,
        userId,
        fullName,
        fullNameAr,
        gender,
        dateOfBirth: new Date(thisYear - (cls.level + 6), (i % 12) + 1, ((i * 7) % 27) + 1),
        nationality: "Yemeni",
        address: "Sana'a",
        bloodType: pick(["A+", "B+", "O+", "AB+", "A-"]),
        status,
        enrolledAt: daysAgo(120),
        currentClassRoomId: status === "ACTIVE" ? cls.id : null,
        guardians: {
          create: [
            { guardianId: guardians[i % guardians.length].id, isPrimary: true },
          ],
        },
      },
    })
    if (status === "ACTIVE") {
      await db.enrollment.create({
        data: { studentId: st.id, classRoomId: cls.id, academicYearId: activeYear.id, status: "ACTIVE", enrolledAt: daysAgo(120) },
      })
    }
    students.push({ id: st.id, classRoomId: cls.id, fullName, status })
  }
  // link sibling to parent user as well (second child)
  await db.studentGuardian.create({ data: { studentId: students[8].id, guardianId: guardians[0].id, isPrimary: false } })

  // ---------------------------------------------------------- attendance (past 14 days, school week Sun-Thu)
  const activeStudents = students.filter((s) => s.status === "ACTIVE")
  let sessionCount = 0
  for (let d = 13; d >= 0; d--) {
    const date = daysAgo(d)
    const dow = date.getDay() // 5=Fri 6=Sat
    if (dow === 5 || dow === 6) continue
    for (const cls of classes) {
      const clsStudents = activeStudents.filter((s) => s.classRoomId === cls.id)
      if (clsStudents.length === 0) continue
      const session = await db.attendanceSession.create({
        data: {
          schoolId: school.id,
          classRoomId: cls.id,
          date,
          takenById: teachers[sessionCount % teachers.length].id,
          status: "SUBMITTED",
        },
      })
      await db.attendanceRecord.createMany({
        data: clsStudents.map((s) => ({ sessionId: session.id, studentId: s.id, status: weighted() })),
      })
      sessionCount++
    }
  }

  // ------------------------------------------------- phase 4: absence approval samples
  const pendingAbsences = await db.attendanceRecord.findMany({
    where: { status: "ABSENT" },
    include: { session: true },
    take: 8,
  })
  for (const r of pendingAbsences.slice(0, 5)) {
    await db.attendanceRecord.update({
      where: { id: r.id },
      data: { approvalStatus: "PENDING" },
    })
  }
  const excusedRecords = await db.attendanceRecord.findMany({ where: { status: "EXCUSED" }, take: 6 })
  for (const r of excusedRecords) {
    await db.attendanceRecord.update({
      where: { id: r.id },
      data: {
        absenceReason: pick(["Medical appointment", "Family emergency", "Travel with family", "Illness"]),
        approvalStatus: "APPROVED",
      },
    })
  }

  // ------------------------------------------------- phase 4: admissions pipeline
  const applicants: [string, string, string][] = [
    ["Yousef Tariq", "يوسف طارق", "MALE"],
    ["Lina Hatem", "لينا حاتم", "FEMALE"],
    ["Mazen Fahmi", "مازن فهمي", "MALE"],
    ["Huda Salim", "هدى سليم", "FEMALE"],
    ["Tareq Anwar", "طارق أنور", "MALE"],
    ["Rana Walid", "رنا وليد", "FEMALE"],
    ["Bilal Osman", "بلال عثمان", "MALE"],
    ["Sawsan Adel", "سوسن عادل", "FEMALE"],
    ["Fadi Jamil", "فادي جميل", "MALE"],
    ["Mona Zuhair", "منى زهير", "FEMALE"],
    ["Kareem Sabri", "كريم صبري", "MALE"],
    ["Dana Nasser", "دانا ناصر", "FEMALE"],
  ]
  const appStatuses = ["NEW", "NEW", "UNDER_REVIEW", "UNDER_REVIEW", "INTERVIEW", "INTERVIEW", "APPROVED", "APPROVED", "REJECTED", "REJECTED", "ENROLLED", "ENROLLED"]
  const applicantStudents = students.filter((s) => s.status === "APPLICANT")
  let admCounter = 0
  for (let i = 0; i < applicants.length; i++) {
    const [fullName, fullNameAr, gender] = applicants[i]
    const status = appStatuses[i]
    admCounter++
    const gl = gradeLevels[Math.floor(rand() * gradeLevels.length)]
    const created = await db.admissionApplication.create({
      data: {
        schoolId: school.id,
        applicationNo: `FAYA-ADM-${String(admCounter).padStart(4, "0")}`,
        fullName,
        fullNameAr,
        gender,
        dateOfBirth: new Date(thisYear - gl.level - 6, (i % 12) + 1, ((i * 5) % 27) + 1),
        nationality: "Yemeni",
        targetGradeLevelId: gl.id,
        previousSchool: rand() > 0.3 ? pick(["Al-Manar School", "Al-Hikma Academy", "Republic School", "Modern Sana'a School"]) : null,
        parentName: pick(guardianNames)[0] ?? "Parent",
        parentPhone: `+9677${String(73000000 + i * 134567).slice(0, 8)}`,
        parentEmail: i % 2 === 0 ? `parent${i + 1}@example.com` : null,
        notes: i % 3 === 0 ? "Sibling of current student" : null,
        status,
        reviewNotes: ["NEW", "NEW"].includes(status) ? null : pick(["Documents complete", "Interview scheduled", "Strong previous record", "Needs English placement test"]),
        reviewedById: ["NEW"].includes(status) ? null : userByEmail["academic@faya.school"].id,
        reviewedAt: ["NEW"].includes(status) ? null : daysAgo(5 + (i % 10)),
        decidedAt: ["APPROVED", "REJECTED", "ENROLLED"].includes(status) ? daysAgo(2 + (i % 4)) : null,
        createdAt: daysAgo(40 - i * 2),
        ...(status === "ENROLLED" && applicantStudents[i % applicantStudents.length]
          ? { studentId: applicantStudents[i % applicantStudents.length].id }
          : {}),
      },
    })
    if (status === "ENROLLED") {
      const st = applicantStudents.find((s) => s.id === created.studentId)
      if (st) {
        const cls = classes[Math.floor(rand() * classes.length)]
        await db.student.update({ where: { id: st.id }, data: { status: "ACTIVE", currentClassRoomId: cls.id, enrolledAt: daysAgo(3) } })
        await db.enrollment.create({ data: { studentId: st.id, classRoomId: cls.id, academicYearId: activeYear.id, status: "ACTIVE", enrolledAt: daysAgo(3) } })
      }
    }
  }

  // ------------------------------------------------- phase 4: student documents (real files on disk)
  const fs = await import("fs")
  const path = await import("path")
  const uploadDir = path.join(process.cwd(), ".data", "uploads")
  fs.mkdirSync(uploadDir, { recursive: true })
  const docTypes = ["BIRTH_CERT", "ID_CARD", "PHOTO", "PREV_REPORT", "VACCINATION"] as const
  const docTitles: Record<(typeof docTypes)[number], [string, string]> = {
    BIRTH_CERT: ["Birth certificate", "شهادة الميلاد"],
    ID_CARD: ["Family ID card", "بطاقة العائلة"],
    PHOTO: ["Personal photo", "صورة شخصية"],
    PREV_REPORT: ["Previous school report", "تقرير المدرسة السابقة"],
    VACCINATION: ["Vaccination record", "سجل التطعيمات"],
  }
  const docStudents = activeStudents.slice(0, 12)
  let docCounter = 0
  for (const s of docStudents) {
    const n = 1 + Math.floor(rand() * 3)
    for (let j = 0; j < n; j++) {
      const type = docTypes[(docCounter + j) % docTypes.length]
      const [title, titleAr] = docTitles[type]
      docCounter++
      const fileName = `seed-doc-${String(docCounter).padStart(4, "0")}.txt`
      fs.writeFileSync(
        path.join(uploadDir, fileName),
        `FAYA-Online-School sample document\nType: ${type}\nTitle: ${title} / ${titleAr}\nUploaded by seed script.\n`
      )
      const verify = docCounter % 3 === 0 ? "PENDING" : docCounter % 7 === 0 ? "REJECTED" : "VERIFIED"
      await db.studentDocument.create({
        data: {
          studentId: s.id,
          type,
          title,
          fileUrl: path.join(".data", "uploads", fileName),
          fileMime: "text/plain",
          fileSize: 140,
          notes: titleAr,
          verifyStatus: verify,
          uploadedById: userByEmail["admin@faya.school"].id,
          verifiedById: verify === "PENDING" ? null : userByEmail["admin@faya.school"].id,
          verifiedAt: verify === "PENDING" ? null : daysAgo(3),
        },
      })
    }
  }

  // ------------------------------------------------- phase 4: discipline records
  const disciplineSamples: [string, string, string, string][] = [
    ["DISRUPTION", "MINOR", "Talking repeatedly during the lesson", "Verbal warning"],
    ["LATE", "MINOR", "Arrived 20 minutes late without excuse", "Note to parents"],
    ["UNIFORM", "MINOR", "Incomplete uniform", "Reminder notice"],
    ["ABSENCE", "MODERATE", "Unexcused absence for two consecutive days", "Parent meeting scheduled"],
    ["FIGHTING", "SEVERE", "Physical altercation during break", "Two-day suspension, parents notified"],
    ["ACADEMIC", "MODERATE", "Repeated missing homework in Mathematics", "Study plan agreed with parents"],
    ["DISRUPTION", "MODERATE", "Using mobile phone in class", "Phone kept until end of day"],
    ["OTHER", "MINOR", "Littering in the corridor", "Cleaning duty"],
  ]
  for (let i = 0; i < disciplineSamples.length; i++) {
    const [category, severity, description, action] = disciplineSamples[i]
    const s = activeStudents[(i * 3) % activeStudents.length]
    await db.disciplineRecord.create({
      data: {
        schoolId: school.id,
        studentId: s.id,
        date: daysAgo(20 - i * 2),
        severity,
        category,
        description,
        action,
        parentNotified: severity !== "MINOR" || i % 2 === 0,
        reportedById: i % 2 === 0 ? userByEmail["teacher@faya.school"].id : userByEmail["principal@faya.school"].id,
      },
    })
  }

  // ------------------------------------------------- phase 4: employee attendance and leave requests
  const allEmployees = employees
  for (let d = 13; d >= 0; d--) {
    const date = daysAgo(d)
    const dow = date.getDay()
    if (dow === 5 || dow === 6) continue
    for (const emp of allEmployees) {
      const raw = weighted()
      const status = raw === "EXCUSED" ? "LEAVE" : raw
      const checkIn = status === "ABSENT" || status === "LEAVE" ? null : new Date(date.getTime() + (status === "LATE" ? 35 : 8) * 60000)
      const checkOut = checkIn ? new Date(date.getTime() + 7 * 3600000) : null
      await db.employeeAttendance.create({
        data: {
          schoolId: school.id,
          employeeId: emp.id,
          date,
          status,
          checkInAt: checkIn,
          checkOutAt: checkOut,
        },
      })
    }
  }
  const leaveSamples: [string, string, number, number, string, string][] = [
    ["teacher@faya.school", "ANNUAL", 7, 9, "Family travel", "PENDING"],
    ["teacher@faya.school", "SICK", -2, -1, "Flu", "APPROVED"],
    ["academic@faya.school", "ANNUAL", 14, 16, "Personal matters", "PENDING"],
    ["accountant@faya.school", "UNPAID", 21, 23, "Personal travel", "REJECTED"],
  ]
  for (const [email, type, from, to, reason, status] of leaveSamples) {
    const emp = employees.find((e) => e.userId === userByEmail[email].id)
    if (!emp) continue
    await db.leaveRequest.create({
      data: {
        employeeId: emp.id,
        type,
        startDate: daysAgo(from),
        endDate: daysAgo(to),
        reason,
        status,
      },
    })
  }

  // ------------------------------------------------- phase 4: guardian custody and emergency contacts
  const allLinks = await db.studentGuardian.findMany()
  for (const link of allLinks) {
    await db.studentGuardian.update({
      where: { id: link.id },
      data: {
        custody: link.isPrimary ? "SOLE" : "JOINT",
        isEmergency: link.isPrimary,
      },
    })
  }

  // ------------------------------------------------- phase 4: attendance settings
  await db.setting.create({
    data: {
      schoolId: school.id,
      key: "attendance",
      value: JSON.stringify({ dayStartTime: "07:45", lateAfterMinutes: 15, checkoutEnabled: true, minAttendanceForPromotion: 75 }),
    },
  })

  // ---------------------------------------------------------- grades (term 1 quizzes)
  for (const cls of classes) {
    const css = await db.classSubject.findMany({ where: { classRoomId: cls.id } })
    const clsStudents = activeStudents.filter((s) => s.classRoomId === cls.id)
    for (const cs of css.slice(0, 4)) {
      for (const s of clsStudents) {
        await db.gradeRecord.create({
          data: {
            termId: term1.id,
            studentId: s.id,
            classSubjectId: cs.id,
            type: pick(["QUIZ", "ASSIGNMENT", "MIDTERM", "PARTICIPATION"]),
            score: Math.round(55 + rand() * 44),
            maxScore: 100,
            enteredById: teachers[0].id,
          },
        })
      }
    }
  }

  // ---------------------------------------------------------- assignments & submissions (portal demo)
  for (const cls of classes.slice(0, 4)) {
    const css = await db.classSubject.findMany({ where: { classRoomId: cls.id }, include: { subject: true } })
    for (const cs of css.slice(0, 2)) {
      const a = await db.assignment.create({
        data: {
          schoolId: school.id,
          classRoomId: cls.id,
          subjectId: cs.subjectId,
          teacherId: cs.teacherId,
          title: `${cs.subject.name} worksheet ${1 + Math.floor(rand() * 5)}`,
          titleAr: `ورقة عمل ${cs.subject.nameAr}`,
          description: "Complete the exercises and submit before the due date.",
          dueDate: daysAhead(2 + Math.floor(rand() * 10)),
          maxScore: 100,
          status: "PUBLISHED",
        },
      })
      const clsStudents = activeStudents.filter((s) => s.classRoomId === cls.id)
      for (const s of clsStudents.slice(0, Math.ceil(clsStudents.length / 2))) {
        const submitted = rand() > 0.3
        await db.submission.create({
          data: {
            assignmentId: a.id,
            studentId: s.id,
            submittedAt: submitted ? daysAgo(1) : null,
            status: submitted ? (rand() > 0.5 ? "GRADED" : "SUBMITTED") : "PENDING",
            score: submitted && rand() > 0.5 ? Math.round(60 + rand() * 40) : null,
            feedback: submitted && rand() > 0.5 ? "Good work, review question 3." : null,
          },
        })
      }
    }
  }

  // ---------------------------------------------------------- exams (upcoming + one graded quiz)
  for (const cls of classes.slice(0, 6)) {
    const css = await db.classSubject.findMany({ where: { classRoomId: cls.id }, include: { subject: true } })
    if (css.length === 0) continue
    const cs = css[0]
    const exam = await db.exam.create({
      data: {
        schoolId: school.id,
        termId: term1.id,
        classRoomId: cls.id,
        subjectId: cs.subjectId,
        title: `${cs.subject.name} Quiz 2`,
        titleAr: `اختبار ${cs.subject.nameAr} ٢`,
        type: "QUIZ",
        examDate: daysAhead(3 + Math.floor(rand() * 7), 9),
        durationMin: 45,
        totalScore: 100,
        status: "SCHEDULED",
      },
    })
    void exam
  }

  // ---------------------------------------------------------- finance
  const feeTypes = await Promise.all(
    (
      [
        ["TUI", "Tuition Fee", "الرسوم الدراسية", 350000, "ANNUAL"],
        ["REG", "Registration Fee", "رسوم التسجيل", 25000, "ONE_TIME"],
        ["TRA", "Transportation Fee", "رسوم النقل", 120000, "TERM"],
        ["BKS", "Books & Supplies", "الكتب والمستلزمات", 45000, "ANNUAL"],
      ] as const
    ).map(([code, name, nameAr, amount, frequency]) =>
      db.feeType.create({ data: { schoolId: school.id, code, name, nameAr, amount, frequency } })
    )
  )

  let invoiceCounter = 0
  let receiptCounter = 0
  const financeEmployeeId = employees.find((e) => e.fullName === "Fuad Nasser")!.id
  for (const s of activeStudents) {
    invoiceCounter++
    const tuition = feeTypes[0]
    const books = feeTypes[3]
    const subtotal = tuition.amount + books.amount
    const discount = rand() > 0.85 ? 20000 : 0
    const total = subtotal - discount
    const roll = rand()
    let status: string = "ISSUED"
    let paid = 0
    if (roll < 0.5) {
      status = "PAID"
      paid = total
    } else if (roll < 0.8) {
      status = "PARTIALLY_PAID"
      paid = Math.round(total * (0.3 + rand() * 0.4))
    } else if (roll < 0.92) {
      status = "ISSUED"
    } else {
      status = "OVERDUE"
    }
    const issueDate = daysAgo(90)
    const dueDate = daysAgo(30)
    const invoice = await db.invoice.create({
      data: {
        schoolId: school.id,
        studentId: s.id,
        invoiceNo: `INV-${thisYear}-${String(invoiceCounter).padStart(4, "0")}`,
        issueDate,
        dueDate,
        status,
        subtotal,
        discount,
        total,
        paid,
        createdById: financeEmployeeId,
        items: {
          create: [
            { feeTypeId: tuition.id, description: "Annual tuition", quantity: 1, unitAmount: tuition.amount, amount: tuition.amount },
            { feeTypeId: books.id, description: "Books & supplies", quantity: 1, unitAmount: books.amount, amount: books.amount },
          ],
        },
      },
    })
    if (paid > 0) {
      receiptCounter++
      await db.payment.create({
        data: {
          invoiceId: invoice.id,
          receiptNo: `RCP-${thisYear}-${String(receiptCounter).padStart(4, "0")}`,
          amount: paid,
          method: pick(["CASH", "BANK_TRANSFER", "CARD"]),
          paidAt: daysAgo(Math.floor(20 + rand() * 60)),
          receivedById: financeEmployeeId,
        },
      })
    }
  }

  await Promise.all(
    (
      [
        ["SALARIES", "November staff salaries", "رواتب الموظفين - نوفمبر", 12000000, 35],
        ["UTILITIES", "Electricity & water", "الكهرباء والمياه", 180000, 12],
        ["SUPPLIES", "Classroom supplies", "مستلزمات الصفوف", 240000, 20],
        ["MAINTENANCE", "Bus maintenance", "صيانة الحافلات", 96000, 9],
        ["OTHER", "Field trip transport", "نقل الرحلة الميدانية", 65000, 4],
      ] as const
    ).map(([category, description, _ar, amount, days]) =>
      db.expense.create({
        data: { schoolId: school.id, category, description, amount, spentAt: daysAgo(days), approvedById: principal.id },
      })
    )
  )

  // ---------------------------------------------------------- communication
  await Promise.all(
    (
      [
        ["Welcome to the 2026-2027 academic year", "أهلاً بكم في العام الدراسي 2026-2027", "Classes begin Sunday. Please review timetables and attendance policies.", "تبدأ الدراسة يوم الأحد. يرجى مراجعة الجداول وسياسات الحضور.", "ALL", true],
        ["Term 1 examinations schedule", "جدول اختبارات الدور الأول", "The examination schedule will be published next week on the calendar.", "سيتم نشر جدول الاختبارات الأسبوع القادم في التقويم.", "ALL", false],
        ["Parent-teacher meetings", "لقاءات أولياء الأمور والمعلمين", "Meetings will be held on Thursday from 9 AM to 1 PM at the main campus.", "عقد اللقاءات الخميس من 9 صباحاً إلى 1 ظهراً في الحرم الرئيسي.", "PARENTS", false],
        ["Library new arrivals", "وصلات جديدة للمكتبة", "50 new bilingual titles have been added to the library this month.", "أضيفت 50 عنواناً جديداً ثنائي اللغة إلى المكتبة هذا الشهر.", "STUDENTS", false],
        ["Fee payment reminder", "تذكير بسداد الرسوم", "Kindly settle outstanding tuition installments before the end of the month.", "نرجو سداد أقساط الرسوم المستحقة قبل نهاية الشهر.", "PARENTS", false],
      ] as const
    ).map(([title, titleAr, body, bodyAr, audience, pinned]) =>
      db.announcement.create({
        data: { schoolId: school.id, title, titleAr, body, bodyAr, audience, pinned, publishAt: daysAgo(Math.floor(rand() * 10)), createdById: userByEmail["admin@faya.school"].id },
      })
    )
  )

  await Promise.all(
    (
      [
        ["Midterm examinations begin", "بدء اختبارات منتصف الفصل", "EXAM", 6],
        ["National holiday", "عطلة وطنية", "HOLIDAY", 15],
        ["Parent-teacher meeting", "لقاء أولياء الأمور", "MEETING", 8],
        ["Science fair", "معرض العلوم", "ACTIVITY", 20],
        ["Assignment submission deadline", "موعد تسليم الواجبات", "DEADLINE", 3],
        ["Staff development workshop", "ورشة تطوير الموظفين", "MEETING", 12],
      ] as const
    ).map(([title, titleAr, type, days]) =>
      db.event.create({
        data: { schoolId: school.id, title, titleAr, type, startAt: daysAhead(days, 8), audience: "ALL" },
      })
    )
  )

  // notifications for teacher & parent demo users
  await Promise.all([
    db.notification.create({ data: { userId: userByEmail["teacher@faya.school"].id, title: "Attendance reminder", titleAr: "تذكير بالحضور", body: "Remember to submit today's attendance before 10 AM.", bodyAr: "تذكر برصد حضور اليوم قبل الساعة 10 صباحاً.", type: "INFO" } }),
    db.notification.create({ data: { userId: userByEmail["teacher@faya.school"].id, title: "New announcement", titleAr: "إعلان جديد", body: "Welcome to the 2026-2027 academic year.", bodyAr: "أهلاً بكم في العام الدراسي 2026-2027.", type: "INFO" } }),
    db.notification.create({ data: { userId: userByEmail["parent@faya.school"].id, title: "Invoice issued", titleAr: "إصدار فاتورة", body: "A new tuition invoice is available in the finance section.", bodyAr: "فاتورة رسوم جديدة متوفرة في قسم المالية.", type: "WARNING" } }),
    db.notification.create({ data: { userId: userByEmail["parent@faya.school"].id, title: "Absence notification", titleAr: "إشعار غياب", body: "Omar was marked late yesterday.", bodyAr: "تم تسجيل تأخر عمر بالأمس.", type: "INFO" } }),
  ])

  // ------------------------------------------------- phase 5: portal demo (LMS courses, messages, permission requests, appointments)
  const teacherUser = userByEmail["teacher@faya.school"]
  const parentUser = userByEmail["parent@faya.school"]
  const adminUser = userByEmail["admin@faya.school"]
  const teacherEmp = employees.find((e) => e.userId === teacherUser.id)
  if (!teacherEmp) throw new Error("Seed error: employee profile for teacher@faya.school not found")

  // parent's linked children (same StudentGuardian wiring used for the guardian demo above)
  const parentChildren = (
    await db.studentGuardian.findMany({
      where: { guardian: { userId: parentUser.id } },
      include: { student: true },
    })
  ).map((l) => l.student)
  const childA = parentChildren[0] ?? students[0]
  const childB = parentChildren[1] ?? childA

  let courseCount = 0
  let lessonCount = 0

  // courses live on the teacher's own classSubjects (English pack + Maths pack + one draft)
  const teacherClassSubjects = await db.classSubject.findMany({
    where: { teacherId: teacherEmp.id },
    include: { subject: true, classRoom: true },
  })
  const anyCs =
    teacherClassSubjects[0] ??
    (await db.classSubject.findFirst({ include: { subject: true, classRoom: true } }))
  const courseCsA = teacherClassSubjects.find((cs) => cs.subject.code === "EN") ?? anyCs
  const courseCsB =
    teacherClassSubjects.find((cs) => cs.subject.code === "MA" && cs.id !== courseCsA?.id) ??
    teacherClassSubjects.find((cs) => cs.id !== courseCsA?.id && cs.classRoomId !== courseCsA?.classRoomId) ??
    courseCsA
  const courseCsDraft = teacherClassSubjects[2] ?? courseCsB

  type LessonSeed = { title: string; titleAr: string; content: string; videoUrl: string; materialUrl: string }

  const EN_LESSONS: LessonSeed[] = [
    {
      title: "Greetings & Classroom English",
      titleAr: "التحيات وعبارات الصف",
      content:
        "In this lesson we learn how to greet classmates and teachers, introduce ourselves, and use polite expressions in everyday classroom situations. Watch the short dialogue video, then practise the phrases in pairs before completing the speaking worksheet.\n\nفي هذا الدرس نتعلّم كيف نحيّي زملاءنا ومعلمينا ونعرّف عن أنفسنا، ونستخدم العبارات المهذبة في مواقف الصف اليومية. شاهد مقطع الحوار ثم تدرّب على العبارات مع زميلك قبل حل ورقة العمل.",
      videoUrl: "https://example.com/videos/greetings-classroom-english.mp4",
      materialUrl: "https://example.com/materials/greetings-speaking-worksheet.pdf",
    },
    {
      title: "Reading: The Little Bird",
      titleAr: "قراءة: العصفور الصغير",
      content:
        "We read a short story about a little bird learning to fly and answer comprehension questions about the characters and events. Students then retell the story in their own words and write two sentences about its lesson.\n\nنقرأ قصة قصيرة عن عصفور صغير يتعلّم الطيران ونجيب عن أسئلة الفهم المتعلقة بالشخصيات والأحداث، ثم يعيد الطلاب سرد القصة بكلماتهم ويكتبون جملتين عن العبرة منها.",
      videoUrl: "https://example.com/videos/reading-the-little-bird.mp4",
      materialUrl: "https://example.com/materials/reading-comprehension-questions.pdf",
    },
    {
      title: "Describing My Family",
      titleAr: "وصف عائلتي",
      content:
        "Students build family vocabulary (parents, siblings, grandparents) and practise the verb 'to have' to describe their own families. The lesson ends with a short writing task: four sentences about your family, using the flashcard words.\n\nيتعلم الطلاب مفردات العائلة (الوالدان، الإخوة، الأجداد) ويتدربون على استخدام الفعل للملكية لوصف عائلاتهم، وينتهي الدرس بواجب كتابي قصير من أربع جمل باستخدام مفردات البطاقات.",
      videoUrl: "https://example.com/videos/describing-my-family.mp4",
      materialUrl: "https://example.com/materials/family-vocabulary-flashcards.pdf",
    },
  ]

  const MA_LESSONS: LessonSeed[] = [
    {
      title: "Algebraic Fractions",
      titleAr: "الكسور الجبرية",
      content:
        "We review how to simplify algebraic fractions by factoring numerators and denominators, then practise adding and subtracting fractions with different denominators. Follow the worked examples in the video and finish the practice set before the next lesson.\n\nنراجع تبسيط الكسور الجبرية بتحليل البسط والمقام، ثم نتدرب على جمع الكسور وطرحها بمقامات مختلفة. تابع الأمثلة المحلولة في الفيديو وأكمل مجموعة التمارين قبل الدرس القادم.",
      videoUrl: "https://example.com/videos/algebraic-fractions.mp4",
      materialUrl: "https://example.com/materials/algebraic-fractions-practice.pdf",
    },
    {
      title: "Linear Equations in One Variable",
      titleAr: "المعادلات الخطية بمتغير واحد",
      content:
        "This lesson shows how to solve linear equations step by step using inverse operations, including equations with brackets and fractions. Students check their answers by substitution and prepare two equations of their own for the class activity.\n\nيوضح هذا الدرس كيفية حل المعادلات الخطية خطوة بخطوة بالعمليات العكسية، بما فيها المعادلات التي تحتوي أقواساً وكسوراً، ويتحقق الطلاب من إجاباتهم بالتعويض ويعدّون معادلتين من إبداعهم لنشاط الصف.",
      videoUrl: "https://example.com/videos/linear-equations-one-variable.mp4",
      materialUrl: "https://example.com/materials/linear-equations-worksheet.pdf",
    },
  ]

  const genericLessons = (name: string, nameAr: string): LessonSeed[] => [
    {
      title: `Introduction to ${name}`,
      titleAr: `مقدمة في ${nameAr}`,
      content:
        `An opening lesson that maps out what we will study this term and why ${name} matters in daily life. Watch the overview video and complete the warm-up questions in the worksheet.\n\nدرس تمهيدي يحدد ما سندرسه هذا الدور وأهمية ${nameAr} في حياتنا اليومية. شاهد الفيديو التعريفي ثم أجب عن أسئلة التهيئة في ورقة العمل.`,
      videoUrl: `https://example.com/videos/introduction-${name.toLowerCase().replace(/\s+/g, "-")}.mp4`,
      materialUrl: `https://example.com/materials/warm-up-questions.pdf`,
    },
    {
      title: `${name} in Daily Life`,
      titleAr: `${nameAr} في الحياة اليومية`,
      content:
        `We connect the key ideas of ${name} to real situations at home and school, then work through three guided examples as a class.\n\nنربط الأفكار الأساسية في ${nameAr} بمواقف حقيقية في المنزل والمدرسة، ثم نحل ثلاثة أمثلة موجهة معاً كصف.`,
      videoUrl: `https://example.com/videos/${name.toLowerCase().replace(/\s+/g, "-")}-in-daily-life.mp4`,
      materialUrl: `https://example.com/materials/guided-examples.pdf`,
    },
  ]

  const courseDescription = (cs: (typeof teacherClassSubjects)[number]) =>
    `Term 1 ${cs.subject.name} course for ${cs.classRoom.name}: weekly lessons with videos, worksheets and revision notes.\nمقرر ${cs.subject.nameAr} للدور الأول لهذا الصف: دروس أسبوعية مع مقاطع مرئية وأوراق عمل وملاحظات مراجعة.`

  const createCourse = async (
    cs: (typeof teacherClassSubjects)[number],
    status: "PUBLISHED" | "DRAFT",
    lessons: LessonSeed[]
  ) => {
    const course = await db.course.create({
      data: {
        schoolId: school.id,
        classRoomId: cs.classRoomId,
        subjectId: cs.subjectId,
        teacherId: teacherEmp.id,
        title: `${cs.subject.name} · ${cs.classRoom.name}`,
        titleAr: `${cs.subject.nameAr} · ${cs.classRoom.nameAr}`,
        description: courseDescription(cs),
        status,
      },
    })
    for (const [i, l] of lessons.entries()) {
      await db.lesson.create({
        data: {
          courseId: course.id,
          title: l.title,
          titleAr: l.titleAr,
          content: l.content,
          videoUrl: l.videoUrl,
          materialUrl: l.materialUrl,
          orderIndex: i,
        },
      })
    }
    courseCount++
    lessonCount += lessons.length
  }

  if (courseCsA && courseCsB && courseCsDraft) {
    await createCourse(courseCsA, "PUBLISHED", courseCsA.subject.code === "EN" ? EN_LESSONS : genericLessons(courseCsA.subject.name, courseCsA.subject.nameAr))
    await createCourse(courseCsB, "PUBLISHED", courseCsB.subject.code === "MA" ? MA_LESSONS : genericLessons(courseCsB.subject.name, courseCsB.subject.nameAr))
    await createCourse(courseCsDraft, "DRAFT", genericLessons(courseCsDraft.subject.name, courseCsDraft.subject.nameAr))
  }

  // ------------------------------------------------- phase 6: LMS & examinations demo
  const studentUser = userByEmail["student@faya.school"]
  const demoStudent = (await db.student.findUnique({ where: { userId: studentUser.id } })) ?? childA
  let questionCount = 0
  let attemptCount = 0

  // assessment weights for weighted grading on a few class-subjects
  for (const cls of classes.slice(0, 3)) {
    const css = await db.classSubject.findMany({ where: { classRoomId: cls.id } })
    for (const cs of css.slice(0, 2)) {
      await db.classSubject.update({
        where: { id: cs.id },
        data: { weights: JSON.stringify({ QUIZ: 0.2, ASSIGNMENT: 0.2, MIDTERM: 0.3, FINAL: 0.2, PARTICIPATION: 0.1 }) },
      })
    }
  }

  // bilingual question bank across question types
  const qbSeed: [string, string, string, string | null, string | null, number, string][] = [
    ["MCQ", "What is the past tense of the verb 'to write'?", "ما هو الزمن الماضي للفعل 'يكتب'؟", JSON.stringify(["writed", "wrote", "written", "writing"]), "1", 2, "EASY"],
    ["MCQ", "Which number completes the sequence: 2, 4, 8, 16, ...?", "أي رقم يكمل المتسلسلة: ٢، ٤، ٨، ١٦، ...؟", JSON.stringify(["24", "32", "20", "18"]), "1", 2, "EASY"],
    ["MCQ", "Water boils at what temperature (°C) at sea level?", "عند أي درجة حرارة (°س) يغلي الماء عند مستوى سطح البحر؟", JSON.stringify(["90", "95", "100", "110"]), "2", 2, "EASY"],
    ["TRUE_FALSE", "The Earth revolves around the Sun.", "تدور الأرض حول الشمس.", JSON.stringify(["True", "False"]), "0", 1, "EASY"],
    ["TRUE_FALSE", "A triangle has four sides.", "للمثلث أربعة أضلاع.", JSON.stringify(["True", "False"]), "1", 1, "EASY"],
    ["SHORT_ANSWER", "Name the largest planet in our solar system.", "اذكر أكبر كوكب في المجموعة الشمسية.", null, "Jupiter", 3, "MEDIUM"],
    ["SHORT_ANSWER", "What is 25% of 200?", "ما هو 25% من 200؟", null, "50", 3, "MEDIUM"],
    ["ESSAY", "Describe your favorite book and explain why you like it (3-5 sentences).", "صف كتابك المفضل واشرح سبب حبك له (٣-٥ جمل).", null, null, 5, "MEDIUM"],
  ]
  const defaultSubjectId = classes[0] ? (await db.classSubject.findFirst({ where: { classRoomId: classes[0].id } }))?.subjectId ?? null : null
  const qbRows = await Promise.all(
    qbSeed.map(([type, text, textAr, options, correctAnswer, points, difficulty]) =>
      db.questionBank.create({
        data: { schoolId: school.id, subjectId: defaultSubjectId, type, text, textAr, options, correctAnswer, points, difficulty },
      })
    )
  )
  // Practice quizzes use only questions cleared for practice and in no exam.
  const practiceSeed: [string, string, string, string][] = [
    ["Which word means the opposite of 'ancient'?", "ما الكلمة التي تعني عكس 'قديم جدًا'؟", JSON.stringify(["modern", "old", "large", "quiet"]), "0"],
    ["What is 15 + 27?", "ما ناتج 15 + 27؟", JSON.stringify(["32", "42", "41", "52"]), "1"],
    ["Which of these is a mammal?", "أي مما يلي من الثدييات؟", JSON.stringify(["Shark", "Eagle", "Dolphin", "Frog"]), "2"],
  ]
  await Promise.all(
    practiceSeed.map(([text, textAr, options, correctAnswer]) =>
      db.questionBank.create({
        data: { schoolId: school.id, subjectId: defaultSubjectId, type: "MCQ", text, textAr, options, correctAnswer, points: 1, difficulty: "EASY", practiceAllowed: true },
      })
    )
  )
  questionCount = qbRows.length + practiceSeed.length

  // an online, delivered exam for the demo student's class with auto-graded MCQs
  const demoClassId = demoStudent.currentClassRoomId ?? classes[0]?.id
  if (demoClassId) {
    const cs = await db.classSubject.findFirst({ where: { classRoomId: demoClassId }, include: { subject: true } })
    const activeEnrollments = await db.enrollment.findMany({
      where: { classRoomId: demoClassId, status: "ACTIVE" },
      select: { studentId: true },
    })
    if (cs) {
      const onlineExam = await db.exam.create({
        data: {
          schoolId: school.id,
          termId: term1.id,
          classRoomId: demoClassId,
          subjectId: cs.subjectId,
          title: `${cs.subject.name} Online Quiz`,
          titleAr: `اختبار ${cs.subject.nameAr} الإلكتروني`,
          type: "QUIZ",
          examDate: daysAgo(2),
          closesAt: daysAhead(30),
          maxAttempts: 5,
          durationMin: 30,
          totalScore: qbRows.reduce((sum, q) => sum + q.points, 0),
          status: "PUBLISHED",
          shuffleQuestions: true,
          shuffleOptions: true,
          createdById: teacherUser.id,
          questions: {
            create: qbRows.slice(0, 6).map((q, i) => ({ questionBankId: q.id, orderIndex: i, points: q.points })),
          },
        },
        include: { questions: true },
      })

      // graded attempt for the demo student (5 of 6 objective points + essay pending grading)
      const attemptAnswers: Record<string, string> = {}
      const eqs = [...onlineExam.questions].sort((a, b) => a.orderIndex - b.orderIndex)
      for (const [i, eq] of eqs.entries()) {
        const qb = qbRows.find((q) => q.id === eq.questionBankId)
        if (!qb) continue
        if (qb.type === "MCQ" || qb.type === "TRUE_FALSE") {
          const opts = JSON.parse(qb.options ?? "[]") as string[]
          // student answers correctly on the first two, misses the third
          attemptAnswers[eq.id] = i < 2 ? opts[Number(qb.correctAnswer ?? 0)] : opts[(Number(qb.correctAnswer ?? 0) + 1) % opts.length]
        } else if (qb.type === "SHORT_ANSWER") {
          attemptAnswers[eq.id] = i === 3 ? (qb.correctAnswer ?? "") : "not sure"
        } else {
          attemptAnswers[eq.id] = "My favorite book is a story about a brave explorer who travels the world."
        }
      }
      await db.examResult.create({
        data: {
          examId: onlineExam.id,
          studentId: demoStudent.id,
          attemptNo: 1,
          status: "SUBMITTED",
          answers: JSON.stringify(attemptAnswers),
          objectiveScore: 5,
          score: null,
          startedAt: daysAgo(2),
          submittedAt: new Date(daysAgo(2).getTime() + 24 * 60 * 1000),
        },
      })
      attemptCount++

      // peer students get quick graded attempts so the grading queue stays small
      for (const e of activeEnrollments.slice(0, 2)) {
        if (e.studentId === demoStudent.id) continue
        await db.examResult.create({
          data: {
            examId: onlineExam.id,
            studentId: e.studentId,
            attemptNo: 1,
            status: "GRADED",
            answers: "{}",
            objectiveScore: 10,
            score: 13,
            published: true,
            startedAt: daysAgo(2),
            submittedAt: new Date(daysAgo(2).getTime() + 30 * 60 * 1000),
            gradedAt: daysAgo(1),
          },
        })
        attemptCount++
      }

      // discussion forum demo on the first published course of this class
      const forumCourse = await db.course.findFirst({ where: { classRoomId: demoClassId, status: "PUBLISHED" } })
      if (forumCourse) {
        const thread = await db.discussionThread.create({
          data: {
            courseId: forumCourse.id,
            authorId: studentUser.id,
            authorRole: "STUDENT",
            title: "Question about lesson 2 — سؤال عن الدرس الثاني",
            body: "Could you explain the second example again? I did not understand the final step.\nهل يمكنك شرح المثال الثاني مرة أخرى؟ لم أفهم الخطوة الأخيرة.",
          },
        })
        await db.discussionPost.create({
          data: { threadId: thread.id, authorId: teacherUser.id, authorRole: "TEACHER", body: "Of course — the final step is just simplifying both sides. See the attached slide from lesson 2.\nبالتأكيد — الخطوة الأخيرة هي تبسيط الطرفين فقط.", isAnswer: true },
        })
        await db.lessonProgress.createMany({
          data: (await db.lesson.findMany({ where: { course: { classRoomId: demoClassId } }, take: 3, orderBy: { orderIndex: "asc" } }))
            .slice(0, 2)
            .map((l) => ({ lessonId: l.id, studentId: demoStudent.id })),
        })
      }
    }
  }

  // direct messages between the demo parent and the demo teacher
  const messageData = [
    {
      senderId: parentUser.id,
      recipientId: teacherUser.id,
      subject: "Question about Omar's homework — سؤال عن واجب عمر",
      body: "Hello Ms. Sara,\nOmar mentioned there is a reading worksheet due this week. Could you share the instructions so we can finish it at home?\n\nمرحباً أستاذة سارة،\nذكر عمر أن هناك ورقة عمل للقراءة يجب تسليمها هذا الأسبوع. هل يمكنك مشاركة التعليمات حتى ننهيها في المنزل؟",
      readAt: null,
      createdAt: daysAgo(1),
    },
    {
      senderId: teacherUser.id,
      recipientId: parentUser.id,
      subject: "Omar's progress this week — تقدم عمر هذا الأسبوع",
      body: "Dear Mr. Khalid,\nOmar participated well in our reading circle today. Please make sure he brings his story book on Sunday for the reading log check.\n\nالأستاذ خالد المحترم،\nشارك عمر بفاعلية في حلقة القراءة اليوم. نرجو التأكد من إحضار كتاب القصة يوم الأحد لمراجعة سجل القراءة.",
      readAt: null,
      createdAt: daysAgo(0),
    },
    {
      senderId: parentUser.id,
      recipientId: teacherUser.id,
      subject: "Absence last Thursday — الغياب الخميس الماضي",
      body: "Hello Ms. Sara,\nOmar stayed home last Thursday because of a fever. He is fine now. Kindly let us know which lessons we should review.\n\nمرحباً أستاذة سارة،\nبقي عمر في المنزل الخميس الماضي بسبب ارتفاع في الحرارة، وهو بخير الآن. نرجو إفادنا بالدروس التي ينبغي مراجعتها.",
      readAt: daysAgo(6),
      createdAt: daysAgo(7),
    },
    {
      senderId: teacherUser.id,
      recipientId: userByEmail["student@faya.school"].id,
      subject: "Great work on the reading log — عمل رائع في سجل القراءة",
      body: "Hello Omar,\nYour reading log looks excellent this week. Keep bringing your story book every Sunday, and feel free to ask me any question about the lessons.\n\nعمر،\nسجل القراءة الخاص بك ممتاز هذا الأسبوع. استمر في إحضار كتاب القصة كل يوم أحد، ولا تتردد في سؤالي عن أي درس.",
      readAt: null,
      createdAt: daysAgo(1),
    },
    {
      senderId: teacherUser.id,
      recipientId: parentUser.id,
      subject: "Welcome to the new term — أهلاً بكم في الدور الجديد",
      body: "Dear parents,\nWelcome to the new term. My office hours are Sunday and Wednesday from 10 to 11 AM, and I am happy to meet you at the main campus.\n\nأولياء الأمور الكرام،\nأهلاً بكم في الدور الجديد. ساعات استقبالي الأحد والأربعاء من 10 إلى 11 صباحاً، ويسعدني لقاؤكم في الحرم الرئيسي.",
      readAt: daysAgo(5),
      createdAt: daysAgo(6),
    },
  ]
  const messageCount = (await Promise.all(messageData.map((m) => db.message.create({ data: m })))).length

  // permission requests from the parent (2 pending + 1 approved by the school admin)
  const permissionRequestCount = (
    await db.permissionRequest.createMany({
      data: [
        {
          schoolId: school.id,
          studentId: childA.id,
          requestedById: parentUser.id,
          type: "EARLY_PICKUP",
          details: "Family travel on Sunday — requesting early pickup at 12:30 PM.\nسفر عائلي يوم الأحد — نطلب الاستلام المبكر الساعة 12:30 ظهراً.",
          status: "PENDING",
          createdAt: daysAgo(1),
        },
        {
          schoolId: school.id,
          studentId: childB.id,
          requestedById: parentUser.id,
          type: "VISITOR",
          details: "Requesting a visitor pass for the student's uncle to attend the morning assembly.\nطلب تصريح دخول لعم الطالب لحضور الطابور الصباحي.",
          status: "PENDING",
          createdAt: daysAgo(0),
        },
        {
          schoolId: school.id,
          studentId: childA.id,
          requestedById: parentUser.id,
          type: "LEAVE",
          details: "Requesting two days of leave for a family wedding out of the city.\nطلب إجازة يومين لحضور زواج عائلي خارج المدينة.",
          status: "APPROVED",
          decisionNote: "Approved — please collect the homework pack from the homeroom teacher.\nتمت الموافقة — يرجى استلام حزمة الواجبات من معلم الصف.",
          decidedById: adminUser.id,
          decidedAt: daysAgo(1),
          createdAt: daysAgo(3),
        },
      ],
    })
  ).count

  // parent-teacher meeting appointments (pending / approved / rescheduled)
  const appointmentCount = (
    await db.appointment.createMany({
      data: [
        {
          schoolId: school.id,
          teacherId: teacherEmp.id,
          parentId: parentUser.id,
          studentId: childA.id,
          preferredAt: daysAhead(3, 10),
          reason: "Discuss Omar's reading level and homework routine.\nمناقشة مستوى القراءة وروتين الواجبات.",
          status: "PENDING",
        },
        {
          schoolId: school.id,
          teacherId: teacherEmp.id,
          parentId: parentUser.id,
          studentId: childB.id,
          preferredAt: daysAhead(7, 11),
          reason: "Discuss writing progress and the Term 1 project.\nمناقشة تقدم الكتابة ومشروع الدور الأول.",
          status: "APPROVED",
          responseNote: "Confirmed — please come to the teachers' room at the main campus.\nتم التأكيد — يرجى الحضور إلى غرفة المعلمين في الحرم الرئيسي.",
          decidedAt: daysAgo(0),
        },
        {
          schoolId: school.id,
          teacherId: teacherEmp.id,
          parentId: parentUser.id,
          studentId: childA.id,
          preferredAt: daysAhead(5, 9),
          reason: "Request to discuss classroom participation.\nطلب مناقشة المشاركة داخل الصف.",
          status: "RESCHEDULED",
          proposedAt: daysAhead(6, 12),
          responseNote: "Teacher has a training workshop — proposing Sunday at 12 PM instead.\nلدى المعلمة ورشة تدريبية — يُقترح الأحد الساعة 12 ظهراً بدلاً من ذلك.",
        },
      ],
    })
  ).count

  // ---------------------------------------------------------- library & transport (schema demo rows)
  const books = await Promise.all(
    (
      [
        ["978-1-999-00001-1", "Bilingual Stories for Kids", "قصص ثنائية اللغة للأطفال", "Layla Ahmad", "Stories", 5],
        ["978-1-999-00002-2", "Introduction to Science", "مقدمة في العلوم", "R. Salim", "Science", 8],
        ["978-1-999-00003-3", "Arabic Grammar Basics", "أساسيات النحو العربي", "M. Al-Hibshi", "Arabic", 6],
      ] as const
    ).map(([isbn, title, titleAr, author, category, copiesTotal]) =>
      db.book.create({ data: { schoolId: school.id, isbn, title, titleAr, author, category, copiesTotal, copiesAvailable: copiesTotal } })
    )
  )
  await db.bookLoan.create({
    data: { bookId: books[0].id, studentId: students[0].id, borrowedAt: daysAgo(5), dueAt: daysAhead(9), returnedAt: null },
  })

  const vehicle = await db.vehicle.create({
    data: { schoolId: school.id, plateNo: "SA-24-1188", model: "Toyota Coaster 2023", capacity: 28, driverName: "Ali Sanad", driverPhone: "+967771234500" },
  })
  const route = await db.transportRoute.create({
    data: { schoolId: school.id, vehicleId: vehicle.id, name: "Route 1 - Hadda", nameAr: "خط 1 - حدة", stops: JSON.stringify(["Main gate", "Hadda center", "North loop"]) },
  })
  await db.studentTransport.create({ data: { studentId: students[0].id, routeId: route.id, stopName: "Hadda center", feeAmount: 120000 } })

  // ---------------------------------------------------------- phase 7: salaries, fee structures, payroll, transport & refunds demo
  const round2 = (v: number) => Math.round(v * 100) / 100
  for (const [i, emp] of employees.entries()) {
    await db.employee.update({
      where: { id: emp.id },
      data: {
        basicSalary: emp.isTeacher ? 380000 + i * 10000 : 320000 + i * 8000,
        contractType: i % 5 === 4 ? "PART_TIME" : "FULL_TIME",
      },
    })
  }

  const phase7Year = activeYear
  const phase7GradeLevels = gradeLevels
  let structureCount = 0
  if (phase7Year && phase7GradeLevels.length > 0) {
    const tuition = feeTypes.find((f) => f.code === "TUI")!
    const transport = feeTypes.find((f) => f.code === "TRA")!
    for (const gl of phase7GradeLevels.slice(0, 4)) {
      for (const [ft, amount] of [
        [tuition, 350000 + gl.level * 20000],
        [transport, 120000],
      ] as const) {
        await db.feeStructure.create({
          data: { schoolId: school.id, academicYearId: phase7Year.id, gradeLevelId: gl.id, feeTypeId: ft.id, amount },
        })
        structureCount++
      }
    }
  }

  let payrollCount = 0
  const activeEmployees = await db.employee.findMany({ where: { status: "ACTIVE" } })
  if (activeEmployees.length > 0) {
    const payslipRows = activeEmployees.map((e) => {
      const basic = e.basicSalary ?? 0
      const allowances = round2((basic * 10) / 100)
      const net = round2(basic + allowances)
      return { employeeId: e.id, basic, allowances, deductions: 0, net }
    })
    const run = await db.payrollRun.create({
      data: {
        schoolId: school.id,
        month: "2026-11",
        status: "PROCESSED",
        totalGross: round2(payslipRows.reduce((s, p) => s + p.basic + p.allowances, 0)),
        totalNet: round2(payslipRows.reduce((s, p) => s + p.net, 0)),
        processedById: userByEmail["admin@faya.school"].id,
        payslips: { create: payslipRows },
      },
    })
    void run
    payrollCount = payslipRows.length
  }

  // second vehicle/route + one more assignment so the transport tabs have data
  const vehicle2 = await db.vehicle.create({
    data: { schoolId: school.id, plateNo: "SA-24-2277", model: "Hyundai County 2022", capacity: 24, driverName: "Marim Qassem", driverPhone: "+967771234501" },
  })
  const route2 = await db.transportRoute.create({
    data: { schoolId: school.id, vehicleId: vehicle2.id, name: "Route 2 - AlRawdah", nameAr: "خط 2 - الروضة", stops: JSON.stringify(["East gate", "AlRawdah street", "University road"]) },
  })
  await db.studentTransport.create({ data: { studentId: students[1].id, routeId: route2.id, stopName: "East gate", feeAmount: 130000 } })

  // extra library loans: one active, one returned late with a fine
  await db.bookLoan.create({
    data: { bookId: books[1].id, studentId: students[1].id, borrowedAt: daysAgo(3), dueAt: daysAhead(11), returnedAt: null },
  })
  await db.bookLoan.create({
    data: { bookId: books[2].id, studentId: students[2].id, borrowedAt: daysAgo(20), dueAt: daysAgo(6), returnedAt: daysAgo(2), fine: 4 },
  })

  // a pending refund on the first payment
  const firstPayment = await db.payment.findFirst({ orderBy: { paidAt: "asc" } })
  if (firstPayment) {
    await db.refund.create({
      data: {
        schoolId: school.id,
        paymentId: firstPayment.id,
        amount: Math.min(50000, Math.floor(firstPayment.amount / 4)),
        reason: "Sibling discount applied retroactively — partial refund.\nخصم أخ لطم تم تطبيقه بأثر رجعي — استرداد جزئي.",
        status: "PENDING",
        requestedById: userByEmail["admin@faya.school"].id,
      },
    })
  }

  // ---------------------------------------------------------- phase 8: notification templates, channel config, webhook demo
  await db.messageTemplate.createMany({
    data: [
      {
        schoolId: school.id,
        code: "FEE_REMINDER",
        name: "Fee due reminder",
        channel: "SMS",
        subjectEn: "Fee reminder — {{studentName}}",
        subjectAr: "تذكير بالرسوم — {{studentName}}",
        bodyEn: "Dear parent, the invoice for {{studentName}} ({{amount}}) is due on {{dueDate}}. Please settle it at the school finance office.",
        bodyAr: "ولي الأمر المحترم، الفاتورة الخاصة بالطالب {{studentName}} بمبلغ {{amount}} تستحق في {{dueDate}}. نرجو السداد في مكتب المالية.",
        variables: JSON.stringify(["studentName", "amount", "dueDate"]),
        isSystem: true,
      },
      {
        schoolId: school.id,
        code: "EXAM_REMINDER",
        name: "Upcoming exam reminder",
        channel: "EMAIL",
        subjectEn: "Upcoming exam: {{examTitle}}",
        subjectAr: "اختبار قادم: {{examTitle}}",
        bodyEn: "Dear parent, {{studentName}} has {{examTitle}} on {{examDate}}. Please make sure the revision plan is followed.",
        bodyAr: "ولي الأمر المحترم، لدى الطالب {{studentName}} اختبار {{examTitle}} بتاريخ {{examDate}}. نرجو المتابعة وفق خطة المراجعة.",
        variables: JSON.stringify(["studentName", "examTitle", "examDate"]),
        isSystem: true,
      },
      {
        schoolId: school.id,
        code: "EMERGENCY_BROADCAST",
        name: "Emergency broadcast",
        channel: "ANY",
        subjectEn: "EMERGENCY — FAYA School",
        subjectAr: "طوارئ — مدرسة فايا",
        bodyEn: "{{message}}",
        bodyAr: "{{message}}",
        variables: JSON.stringify(["message"]),
        isSystem: true,
      },
    ],
  })

  await db.setting.upsert({
    where: { key: "integrations.channels" },
    create: {
      key: "integrations.channels",
      value: JSON.stringify({
        EMAIL: { provider: "console", from: "no-reply@faya.school" },
        SMS: { provider: "console", senderId: "FAYA" },
        WHATSAPP: { provider: "console" },
        PUSH: { provider: "console" },
      }),
    },
    update: {},
  })

  await db.webhookSubscription.create({
    data: {
      schoolId: school.id,
      name: "Demo receiver (inactive)",
      url: "https://example.com/faya-webhooks",
      secret: "whsec_" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2),
      events: JSON.stringify(["*"]),
      isActive: false,
    },
  })

  await db.notificationDelivery.createMany({
    data: [
      {
        schoolId: school.id,
        channel: "EMAIL",
        provider: "console",
        recipient: "accountant@faya.school",
        templateCode: "FEE_REMINDER",
        subject: "Fee reminder — Omar Khalid",
        body: "Dear parent, the invoice for Omar Khalid (350000 YER) is due on 2026-12-25.",
        status: "SIMULATED",
        attempts: 1,
        sentAt: daysAgo(1),
      },
      {
        schoolId: school.id,
        channel: "SMS",
        provider: "console",
        recipient: "+967771234598",
        templateCode: "FEE_REMINDER",
        body: "تذكير: فاتورة عمر خالد تستحق قريباً. نرجو السداد في مكتب المالية.",
        status: "SIMULATED",
        attempts: 1,
        sentAt: daysAgo(1),
      },
    ],
  })

  // ---------------------------------------- phase 8 completion: live sessions, gateway config, demo intent, calendar token
  const courses = await db.course.findMany({ orderBy: { title: "asc" } })
  if (courses.length > 0) {
    await db.liveSession.createMany({
      data: courses.slice(0, 2).map((c, i) => ({
        schoolId: school.id,
        courseId: c.id,
        title: `Live lesson ${i + 1} — ${c.title}`,
        titleAr: `حصة مباشرة ${i + 1} — ${c.titleAr ?? c.title}`,
        provider: "JITSI",
        joinUrl: newJitsiRoomUrl(),
        scheduledAt: daysAhead(3 + i * 2, 10),
        durationMin: 45,
        status: "SCHEDULED",
        createdById: userByEmail["admin@faya.school"].id,
      })),
    })
    await db.liveSession.create({
      data: {
        schoolId: school.id,
        courseId: courses[0].id,
        title: "Completed live lesson — " + courses[0].title,
        titleAr: "حصة مباشرة منتهية — " + (courses[0].titleAr ?? courses[0].title),
        provider: "JITSI",
        joinUrl: newJitsiRoomUrl(),
        scheduledAt: daysAgo(4),
        durationMin: 45,
        status: "ENDED",
        createdById: userByEmail["admin@faya.school"].id,
      },
    })
  }

  await db.setting.upsert({
    where: { key: "finance.gateway" },
    create: {
      key: "finance.gateway",
      value: JSON.stringify({
        provider: "MANUAL",
        bankName: "Bank of Yemen and Gulf",
        accountNo: "1234567-88",
        iban: "YE41BOYF1234567-88",
        instructions: "Transfer to the school account and submit the transfer reference here. The finance office confirms payments against the bank statement.\nحوّل إلى حساب المدرسة ثم أرسل رقم المرجع هنا ليقوم مكتب المالية بالتأكيد مقابل كشف الحساب.",
      }),
    },
    update: {},
  })

  const openInvoice = await db.invoice.findFirst({ where: { status: { notIn: ["PAID", "CANCELLED"] } }, orderBy: { dueDate: "asc" } })
  if (openInvoice) {
    const paidAgg = await db.payment.aggregate({ where: { invoiceId: openInvoice.id }, _sum: { amount: true } })
    const remaining = Math.max(0, openInvoice.total - (paidAgg._sum.amount ?? 0))
    await db.paymentIntent.create({
      data: {
        schoolId: school.id,
        invoiceId: openInvoice.id,
        amount: Math.min(remaining, 100000),
        method: "BANK_TRANSFER",
        provider: "MANUAL",
        reference: "TRF-2026-0117",
        status: "AWAITING_CONFIRMATION",
        createdById: userByEmail["admin@faya.school"].id,
      },
    })
  }

  await db.user.update({ where: { email: "admin@faya.school" }, data: { calendarToken: "cal_" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) } })
  await db.user.update({ where: { email: "parent@faya.school" }, data: { calendarToken: "cal_" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) } })

  await db.setting.create({
    data: { schoolId: school.id, key: "platform", value: JSON.stringify({ launchedAt: new Date().toISOString(), version: "0.1.0", seeded: true }) },
  })

  // ---------------------------------------------------------- audit seed
  await db.auditLog.create({
    data: { userId: userByEmail["admin@faya.school"].id, action: "SYSTEM_SEED", entity: "Platform", meta: JSON.stringify({ note: "Initial demo data" }) },
  })

  console.log("Seed complete:")
  console.log(`  users: ${userRecords.length}, roles: ${roleRecords.length}, permissions: ${permRecords.length}`)
  console.log(`  classes: ${classes.length}, students: ${students.length} (${activeStudents.length} active), invoices: ${invoiceCounter}, payments: ${receiptCounter}`)
  console.log(`  phase5: courses: ${courseCount}, lessons: ${lessonCount}, messages: ${messageCount}, permissionRequests: ${permissionRequestCount}, appointments: ${appointmentCount}`)
  console.log(`  phase6: questions: ${questionCount}, examAttempts: ${attemptCount}`)
  console.log(`  phase7: feeStructures: ${structureCount}, payrollPayslips: ${payrollCount}, books: ${books.length}, vehicles: 2`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await db.$disconnect()
  })

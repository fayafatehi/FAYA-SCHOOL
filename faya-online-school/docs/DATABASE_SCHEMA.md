# DATABASE_SCHEMA.md — FAYA-Online-School

> Source of truth: `prisma/schema.prisma` (48 models). Preview engine: SQLite; production target: PostgreSQL (§7). Companion: ARCHITECTURE.md, API_DOCUMENTATION.md.

## 1. Domains overview

| Domain | Models |
|---|---|
| Organization | School, Branch, Department |
| Identity & security | User, Role, Permission, UserRole, RolePermission, LoginAttempt, AuditLog |
| Academic structure | AcademicYear, Term, GradeLevel, ClassRoom, Subject, ClassSubject, TimetableSlot |
| People | Student, Guardian, StudentGuardian, Employee, Enrollment |
| Attendance | AttendanceSession, AttendanceRecord |
| Learning (schema-ready) | Course, Lesson, Assignment, Submission |
| Examinations (schema-ready) | QuestionBank, Exam, ExamQuestion, ExamResult |
| Grades | GradeRecord, ReportCard |
| Finance | FeeType, Invoice, InvoiceItem, Payment, Expense, Scholarship |
| Communication | Announcement, Notification, Message, Event |
| Library / Transport (schema-ready) | Book, BookLoan, Vehicle, TransportRoute, StudentTransport |
| HR (schema-ready) | PayrollRun, Payslip, LeaveRequest |
| Configuration | Setting |

## 2. ERD (core academic + people + finance)

```
School 1───* Branch        School 1───* Department
  │
  ├─1───* AcademicYear 1───* Term
  │            │
  │            ├──1───* ClassRoom *───1 GradeLevel
  │            │              │
  │            │              ├─*─── Enrollment *───1 Student
  │            │              ├─*─── ClassSubject *───1 Subject
  │            │              │             │
  │            │              ├─*─── AttendanceSession ──*── AttendanceRecord
  │            │              ├─*─── Assignment ──*── Submission
  │            │              ├─*─── Exam ──*── ExamQuestion / ExamResult
  │            │              └─*─── TimetableSlot
  │            │
  │            └─1───* GradeRecord *───1 ClassSubject
  │            └─1───* ReportCard
  │
  ├─1───* Student *───1 User (optional portal login, @unique)
  │           │
  │           ├──*─── StudentGuardian *───1 Guardian (1 User optional)
  │           ├──*─── Invoice ──*── InvoiceItem ──1 FeeType
  │           │              │
  │           │              └─*─── Payment
  │           ├──*─── GradeRecord / ExamResult / Submission
  │           └─1───1 StudentTransport ──1 TransportRoute ──1 Vehicle
  │
  └─1───* Employee ──1 User (optional, @unique)
              ├─ homeroom of ClassRoom
              ├─ teaches ClassSubject
              ├─ marks AttendanceSession
              └─*─── Payslip ──1 PayrollRun

Security: User *──* Role ──*── Permission        (UserRole, RolePermission)
          User 1──* LoginAttempt / AuditLog / Notification / Message
Config:   Setting (school-scoped key/value JSON)
```

## 3. Key tables (columns and semantics)

### User
`id, email @unique, passwordHash, fullName, fullNameAr, phone, avatarUrl, locale (en|ar), theme, mfaSecret?, mfaEnabled, isActive, failedAttempts, lockedUntil?, lastLoginAt, createdAt, updatedAt`
- Passwords are bcrypt (cost 10); `mfaSecret` is base32 (TOTP).
- `failedAttempts`/`lockedUntil` implement the 5-failure/15-minute lockout.

### Role / Permission / UserRole / RolePermission
- `Permission.key` — 52 seeded keys (`students:create`, `attendance:mark`, …).
- `Role.isSystem` marks the 12 baselines; runtime edits live in `RolePermission` (UI: Roles & Permissions).

### AcademicYear / Term / GradeLevel / ClassRoom
- Exactly one active year (`isActive`); terms activate within their year.
- `ClassRoom(name, nameAr, section, capacity, homeroomTeacherId?, academicYearId, gradeLevelId, branchId?)` — bilingual name generated as `Grade {n} - {section}`.

### Student
`id, schoolId, studentNo @unique (FAYA-STU-XXXX), userId? @unique, fullName, fullNameAr, gender (MALE|FEMALE), dateOfBirth, nationality, address, bloodType, medicalNotes (restricted), status (ACTIVE|APPLICANT|GRADUATED|SUSPENDED|WITHDRAWN), currentClassRoomId?`
- Current class is denormalized onto `currentClassRoomId` for fast rosters; history lives in `Enrollment` (`@@unique([studentId, academicYearId])`).
- `medicalNotes` is only returned by the API to users holding `students:update` (see SECURITY.md).

### Guardian / StudentGuardian
- Guardians may optionally own a portal login (`Guardian.userId @unique`); `StudentGuardian(studentId, guardianId, isPrimary)` implements the parent-child authorization edge.

### Employee
- One table for teachers and staff: `isTeacher`, `position`, `departmentId`, `employeeNo @unique (FAYA-EMP-XXXX)`, `userId? @unique` (login link).
- Referenced by `ClassRoom.homeroomTeacherId`, `ClassSubject.teacherId`, `AttendanceSession.takenById`, `Payment.receivedById`, etc.

### AttendanceSession / AttendanceRecord
- Session = (classRoomId, date, subjectId?) with status OPEN|SUBMITTED; records are `@@unique([sessionId, studentId])` with status PRESENT|ABSENT|LATE|EXCUSED.

### Finance
- `Invoice`: sequential `invoiceNo (INV-YYYY-NNNN)`, `subtotal, discount, total, paid`, `status (DRAFT|ISSUED|PARTIALLY_PAID|PAID|OVERDUE|CANCELLED)`.
- `InvoiceItem(feeTypeId?, description, quantity, unitAmount, amount)`; `total = Σitems − discount` (validated in the create handler).
- `Payment(receiptNo @unique RCP-YYYY-NNNN, amount, method, paidAt, receivedById)` — amount may not exceed `total − paid`; status derives `PARTIALLY_PAID/PAID`.
- `Expense(category, amount, spentAt, approvedById)`; `Scholarship(type PERCENT|FIXED, value)`.

### Communication
- `Announcement(title/titleAr, body/bodyAr, audience ALL|TEACHERS|STUDENTS|PARENTS|STAFF, pinned, publishAt, expiresAt?)`.
- `Notification(userId, title/titleAr, body/bodyAr, type, link?, readAt?)` powers the header bell.

## 4. Conventions

- **Primary keys:** cuid() strings (portable across engines).
- **Bilingual columns:** `name` + `nameAr` pattern for all user-facing entities; the API returns both.
- **Status fields** are Strings with zod enums at the boundary (SQLite has no native enums; the same schema stays valid on PostgreSQL).
- **JSON-in-String** fields (`AuditLog.meta`, `Setting.value`, `QuestionBank.options`, `TransportRoute.stops`) — on PostgreSQL these may be migrated to `Json` columns; app code already serializes/deserializes explicitly.
- **Soft deletion:** students → `WITHDRAWN`, employees → `TERMINATED`, users → `isActive=false`; unique business numbers are never reused.
- **Money:** plain Float columns in the preview schema (Yemeni Rial amounts); when switching to PostgreSQL for production, consider `Decimal` for money columns — the API layer already passes numbers only.
- **Tenant isolation:** every domain row carries `schoolId`; queries are school-scoped; the platform layer (users/roles/permissions) is global by design.

## 5. Indexes & constraints highlights

- FK constraints everywhere (Prisma `@relation`), cascade only on pure child rows (records, items, submissions, role/user links).
- Unique: `User.email`, `Student.studentNo`, `Employee.employeeNo`, `Invoice.invoiceNo`, `Payment.receiptNo`, `FeeType[schoolId, code]`, `Subject[schoolId, code]`, `GradeLevel[schoolId, level]`, `StudentGuardian[studentId, guardianId]`, `Enrollment[studentId, academicYearId]`, `AttendanceRecord[sessionId, studentId]`, `ExamResult[examId, studentId]`, `Submission[assignmentId, studentId]`, `ReportCard[termId, studentId]`, `PayrollRun[schoolId, month]`, `Payslip[payrollRunId, employeeId]`, `StudentTransport[studentId]`, `UserRole[userId, roleId]`, `RolePermission[roleId, permissionId]`.
- Hot-path indexes: `date`/`status` on attendance & invoices, `schoolId` on all domain tables, `studentId` on child records.

## 6. Seed data (`prisma/seed.ts`, deterministic)

- 1 school + 2 branches + 5 departments; AY 2026-2027 (active) + 2 terms; grades 1–12.
- 9 subjects, 8 classes, 15 employees (8 teachers), 40 students (38 active) with guardians; one parent user linked to 2 children; one student user linked to Omar Ali.
- 14 school days × 8 classes of attendance history; ~1,500 attendance records; grade records per class-subject; assignments + submissions for the portal; scheduled exams.
- 4 fee types; 38 invoices (paid/partial/issued/overdue mix) + 31 payments; 5 expenses.
- 5 bilingual announcements, 6 events, 4 notifications; 12 role accounts (password `Faya@2026`, bcrypt-hashed).
- Re-runnable: wipes in FK-safe order first (`wipe()`), then inserts; `npm run seed`.

## 7. Migration to PostgreSQL (production)

1. `prisma/schema.prisma` → `provider = "postgresql"`, `DATABASE_URL="postgresql://…"`.
2. Money columns → optional `Decimal @db.Decimal(14,2)` refinement (API unchanged).
3. Optionally promote JSON-in-String columns to `Json`.
4. `npx prisma migrate dev` locally to generate the baseline migration; commit `prisma/migrations/`.
5. Production deploy uses `prisma migrate deploy` (see DEPLOYMENT.md); run the seed only on first install.
6. Verify: `npx prisma db push --skip-generate` must never be used against production (it can drift the migration history) — migrations only.

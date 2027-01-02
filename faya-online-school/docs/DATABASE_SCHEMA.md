# DATABASE_SCHEMA.md — FAYA-Online-School

> Source of truth: `prisma/schema.prisma` (73 models). Preview engine: SQLite; production target: PostgreSQL (§7). Companion: ARCHITECTURE.md, API_DOCUMENTATION.md.

## 1. Domains overview

| Domain | Models |
|---|---|
| Organization | School, Branch, Department |
| Identity & security | User, Role, Permission, UserRole, RolePermission, LoginAttempt, AuditLog |
| Academic structure | AcademicYear, Term, GradeLevel, ClassRoom, Subject, ClassSubject, TimetableSlot |
| People | Student, Guardian, StudentGuardian, Employee, Enrollment, Invitation |
| Admissions | AdmissionApplication |
| Student documents & discipline | StudentDocument, DisciplineRecord |
| Attendance | AttendanceSession, AttendanceRecord |
| Learning (schema-ready) | Course, Lesson, Assignment, Submission |
| Examinations (schema-ready) | QuestionBank, Exam, ExamQuestion, ExamResult |
| Grades | GradeRecord, ReportCard |
| Finance | FeeType, Invoice, InvoiceItem, Payment, Expense, Scholarship |
| Communication | Announcement, Notification, Message, Event |
| Portal & communication (Phase 5) | PermissionRequest, Appointment — the portal APIs also drive existing Message, Notification, Assignment, Submission, GradeRecord, ReportCard rows |
| Library / Transport (schema-ready) | Book, BookLoan, Vehicle, TransportRoute, StudentTransport |
| HR | LeaveRequest, EmployeeAttendance |
| HR (schema-ready) | PayrollRun, Payslip |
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
- `Permission.key` — 58 seeded keys (`students:create`, `attendance:mark`, …).
- `Role.isSystem` marks the 12 baselines; runtime edits live in `RolePermission` (UI: Roles & Permissions).

### AcademicYear / Term / GradeLevel / ClassRoom
- Exactly one active year (`isActive`); terms activate within their year.
- `ClassRoom(name, nameAr, section, capacity, homeroomTeacherId?, academicYearId, gradeLevelId, branchId?)` — bilingual name generated as `Grade {n} - {section}`.

### TimetableSlot
`id, classRoomId, classSubjectId, dayOfWeek (0=Sun … 6=Sat), startTime "HH:mm", endTime "HH:mm", room?` — one weekly lesson slot per class-subject; both relations cascade on delete.
- Index `[classRoomId, dayOfWeek]`; there is **no** DB unique constraint — slot clashes (same class or same teacher overlapping on the same day) are rejected by the API layer (409 `CONFLICT`).

### Student
`id, schoolId, studentNo @unique (FAYA-STU-XXXX), userId? @unique, fullName, fullNameAr, gender (MALE|FEMALE), dateOfBirth, nationality, address, bloodType, medicalNotes (restricted), status (ACTIVE|APPLICANT|GRADUATED|SUSPENDED|WITHDRAWN), currentClassRoomId?`
- Current class is denormalized onto `currentClassRoomId` for fast rosters; history lives in `Enrollment` (`@@unique([studentId, academicYearId])`).
- `medicalNotes` is only returned by the API to users holding `students:update` (see SECURITY.md).

### Guardian / StudentGuardian
- Guardians may optionally own a portal login (`Guardian.userId @unique`, indexed); `Guardian(fullName, fullNameAr?, relationship FATHER|MOTHER|OTHER, phone, email?, occupation?)`.
- `StudentGuardian(studentId, guardianId, isPrimary, custody SOLE|JOINT|NONE, isEmergency)` implements the parent-child authorization edge (`@@unique([studentId, guardianId])`, index on `guardianId`); only one link per student should hold `isPrimary` (enforced by the API).

### AdmissionApplication
`id, schoolId, applicationNo @unique (FAYA-ADM-NNNN), fullName, fullNameAr, gender, dateOfBirth, nationality, targetGradeLevelId?, previousSchool?, parentName, parentPhone, parentEmail?, notes?, status (NEW|UNDER_REVIEW|INTERVIEW|APPROVED|REJECTED|ENROLLED), reviewNotes?, reviewedById?, reviewedAt?, decidedAt?, studentId? @unique, createdAt, updatedAt`
- Public form submissions create `NEW` applications (rate limited per IP); `PATCH /admissions/{id}` moves them through the state machine (`NEW → UNDER_REVIEW → INTERVIEW → APPROVED | REJECTED`, then `APPROVED → ENROLLED` on conversion) and stamps `reviewedById`/`reviewedAt` (+ `decidedAt` on APPROVED/REJECTED).
- `studentId` links the converted Student one-to-one (`@unique`), so an application can enrol at most one student; indexes on `schoolId`, `status`, `createdAt`.

### StudentDocument / DisciplineRecord
- `StudentDocument(studentId, type BIRTH_CERT|ID_CARD|PHOTO|PREV_REPORT|VACCINATION|TRANSFER_CERT|OTHER, title, fileUrl, fileMime?, fileSize?, notes?, verifyStatus PENDING|VERIFIED|REJECTED, verifiedById?, verifiedAt?, uploadedById?)` — file bytes live on disk under `.data/uploads` (`fileUrl`); verify/reject stamps `verifiedById`/`verifiedAt`. Indexes on `studentId`, `verifyStatus`; cascade delete with the student.
- `DisciplineRecord(schoolId, studentId, date, severity MINOR|MODERATE|SEVERE, category DISRUPTION|UNIFORM|ABSENCE|FIGHTING|LATE|ACADEMIC|OTHER, description, action?, parentNotified, reportedById?)` — `parentNotified` triggers guardian notifications at report time; indexes on `studentId`, `schoolId`, `date`; cascade delete with the student.

### Employee
- One table for teachers and staff: `isTeacher`, `position`, `departmentId`, `employeeNo @unique (FAYA-EMP-XXXX)`, `userId? @unique` (login link).
- Referenced by `ClassRoom.homeroomTeacherId`, `ClassSubject.teacherId`, `AttendanceSession.takenById`, `Payment.receivedById`, etc.

### AttendanceSession / AttendanceRecord
- Session = (classRoomId, date, subjectId?) `@@unique([classRoomId, date, subjectId])` with status OPEN|SUBMITTED; records are `@@unique([sessionId, studentId])` with status PRESENT|ABSENT|LATE|EXCUSED.
- Phase 4 additions on `AttendanceRecord`: `checkInAt`/`checkOutAt`/`minutesLate` (student QR self check-in), `absenceReason`, `approvalStatus (NOT_REQUIRED|PENDING|APPROVED|REJECTED)` + `approvedById?` (absence excuse workflow). QR tokens are stateless HMAC strings (`v1.<classRoomId>.<date>.<sig>`, valid the encoded day only) — no token columns are stored. Indexes: `date` on sessions; `studentId`, `status`, `approvalStatus` on records.

### EmployeeAttendance / LeaveRequest
- `EmployeeAttendance(schoolId, employeeId, date, status PRESENT|ABSENT|LATE|LEAVE|REMOTE, checkInAt?, checkOutAt?, note?)` — one row per employee per day (`@@unique([employeeId, date])`, index on `date`); approved leave auto-fills `LEAVE` days (Fri/Sat skipped).
- `LeaveRequest(employeeId, type ANNUAL|SICK|UNPAID|MATERNITY|EMERGENCY, startDate, endDate, reason?, status PENDING|APPROVED|REJECTED)` — the HR decision is recorded on `status` only (no reviewer columns in the schema); index on `employeeId`.

### Finance
- `Invoice`: sequential `invoiceNo (INV-YYYY-NNNN)`, `subtotal, discount, total, paid`, `status (DRAFT|ISSUED|PARTIALLY_PAID|PAID|OVERDUE|CANCELLED)`. M1: `academicYearId?` (→ AcademicYear, onDelete SetNull, indexed) — the school year the invoice bills; fee generation always writes it, a hand-written invoice may. Empty on old invoices: such an invoice counts for the year its issueDate falls in, the last day included.
- `Payment`: M2 adds `walletName?` — the school wallet's name exactly as it was on the day of the payment (the wallet list lives in the Setting row `finance.wallets` as JSON with a stable id per wallet and ships empty). `PaymentIntent` carries the same column; confirming a request copies it onto the payment. Old rows keep it empty (no payment before M2 was made by wallet).
- `Invoice`: M3 adds `credited` (taken off by APPROVED credit notes) and `refunded` (actually paid back to the family) — the rule for what is owed lives in src/lib/invoice-money.ts.
- `Refund`: M3 adds `paidById?`, `paidAt?`, `method?`, `walletName?`, `reference?` — recorded when the refund is marked as paid; the amount then joins invoice.refunded. Refunds paid before M3 keep refunded = 0 (no backfill).
- `CreditNote` (M3): `creditNo (CRN-YYYY-NNNN, unique)`, invoice, amount, reason, `status (PENDING|APPROVED|REJECTED)`, who asked, who decided, when. finance:manage asks, another person with finance:approve decides; all APPROVED notes never pass the invoice's total (checked in the decision transaction).
- `Instalment` (M4): invoice, `number (1..12, unique per invoice)`, dueDate, amount — a plan of 2–12 parts summing exactly to the invoice's total. What is paid of a part is never stored: worked out in src/lib/instalments.ts (net paid fills the oldest part first, credit notes take from the last backwards). `Invoice.planReason?` keeps why the plan was made; only staff read it.
- `NotificationDelivery` (U2): the outbox. `dedupeKey` (unique — nothing goes out
  twice; old rows carry LEGACY:<id>), `kind` (BROADCAST | REMINDER | TEST | ABSENCE |
  EMERGENCY — the expiry and the priority come from it), `sourceId` (the invoice /
  exam / event / guardian the row belongs to), `expireAt` (later: EXPIRED),
  `lastAttemptAt` / `nextTryAt` (the sender's claim and the growing pauses),
  `providerId` (the provider's own message id), `reason` (why CANCELLED or EXPIRED).
  Statuses: QUEUED, SENDING, SENT, DELIVERED, READ, SIMULATED, FAILED, UNKNOWN,
  EXPIRED, CANCELLED. `AbsenceNotice.deliveryId` links a notice to its outbox row.

- `User` (U1): `mfaPendingSecret` (the key waits here until the first code confirms it),
  `lastTotpStep` (the last used 30-second step — a code counts once), `sessionVersion`
  (raised on every password change, two-step change, reset and "sign out everywhere" —
  sessions signed before it stop working). `LoginAttempt.stage` records which step the
  attempt belonged to (PASSWORD | MFA). `RecoveryCode` holds the one-time recovery
  codes — only bcrypt hashes, never the codes themselves.

- `ImportJob` / `ImportItem` (T3): `importNo (IMP-YYYY-NNNN, unique)`, kind (classes|fees|staff|students|guardians), counts (JSON), status (DONE|TAKEN_BACK|PARTLY_TAKEN_BACK), reason (set by a T5 take-back). Items carry model + recordId (the real row id) + a hash of every stored column at the end of the import (recordHash in src/lib/import/core.ts; the take-back compares it). No names, no file content.
- `Closing` + `ClosingLine` (M5): `closingNo (CLS-YYYY-NNNN, unique)`, from, to, `status (OPEN|SENT_BACK|CONFIRMED)`, who closed, who confirmed, when, note (the counter's reason for a difference), `sentBackReason?` (why it was sent back). Lines per method + wallet: countPayments, received, givenBack, expected, counted, difference (the server works them out). Payment and Refund carry closingId (null on money made before the first closing).
- `InvoiceItem(feeTypeId?, description, quantity, unitAmount, amount)`; `total = Σitems − discount` (validated in the create handler).
- `Payment(receiptNo @unique RCP-YYYY-NNNN, amount, method, paidAt, receivedById)` — amount may not exceed `total − paid`; status derives `PARTIALLY_PAID/PAID`.
- `Expense(category, amount, spentAt, approvedById)`; `Scholarship(type PERCENT|FIXED, value)`.

### Communication
- `Announcement(title/titleAr, body/bodyAr, audience ALL|TEACHERS|STUDENTS|PARENTS|STAFF, pinned, publishAt, expiresAt?)`.
- `Notification(userId, title/titleAr, body/bodyAr, type, link?, readAt?)` powers the header bell.
- `Event(schoolId, title/titleAr, description?, type EXAM|HOLIDAY|MEETING|ACTIVITY|DEADLINE, startAt, endAt?, location?, audience? ALL|TEACHERS|STUDENTS|PARENTS)` — calendar entries; index on `startAt`.

### PermissionRequest / Appointment
- `PermissionRequest(schoolId, studentId, requestedById, type EARLY_PICKUP|LEAVE|VISITOR|OTHER (default OTHER), details?, status PENDING|APPROVED|REJECTED (default PENDING), decisionNote?, decidedById?, decidedAt?)` — parent-submitted requests decided by the roles holding `students:update`; `requester`/`decider` are User relations (named `PermissionRequestRequester`/`PermissionRequestDecider`). Indexes on `studentId`, `status`, `schoolId`; decisions are PENDING-only (re-deciding → 409).
- `Appointment(schoolId, teacherId, parentId, studentId?, preferredAt, reason, status PENDING|APPROVED|DECLINED|RESCHEDULED|COMPLETED (default PENDING), proposedAt?, responseNote?, decidedAt?)` — parent-initiated teacher meetings; `teacher` → Employee, `parent` → User, `student` optional. Indexes on `teacherId`, `parentId`, `status`; per-actor transitions are enforced by the API (`allowedAppointmentTransitions`).
- Phase 5 backlink arrays: `School.permissionRequests`/`School.appointments`, `Student.permissionRequests`/`Student.appointments`, `User.requestsMade`/`User.requestsDecided`/`User.appointments` (parent side), `Employee.appointments` (teacher side).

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
- Unique: `User.email`, `Student.studentNo`, `Employee.employeeNo`, `Invoice.invoiceNo`, `Payment.receiptNo`, `FeeType[schoolId, code]`, `Subject[schoolId, code]`, `GradeLevel[schoolId, level]`, `StudentGuardian[studentId, guardianId]`, `Enrollment[studentId, academicYearId]`, `AttendanceSession[classRoomId, date, subjectId]`, `AttendanceRecord[sessionId, studentId]`, `ExamResult[examId, studentId]`, `Submission[assignmentId, studentId]`, `ReportCard[termId, studentId]`, `PayrollRun[schoolId, month]`, `Payslip[payrollRunId, employeeId]`, `StudentTransport[studentId]`, `UserRole[userId, roleId]`, `RolePermission[roleId, permissionId]`, `AdmissionApplication.applicationNo` + `AdmissionApplication.studentId` (one-to-one conversion), `EmployeeAttendance[employeeId, date]`.
- Hot-path indexes: `date`/`status` on attendance & invoices, `schoolId` on all domain tables, `studentId` on child records; Phase 4 adds `TimetableSlot[classRoomId, dayOfWeek]`, `AdmissionApplication[status]`/`[createdAt]`, `StudentDocument[studentId]`/`[verifyStatus]`, `DisciplineRecord[studentId]`/`[date]`, `AttendanceRecord[approvalStatus]`, `EmployeeAttendance[date]`, `LeaveRequest[employeeId]`, `Event[startAt]`; Phase 5 adds `PermissionRequest[studentId]`/`[status]`/`[schoolId]`, `Appointment[teacherId]`/`[parentId]`/`[status]`.

## 6. Seed data (`prisma/seed.ts`, deterministic)

- 1 school + 2 branches + 5 departments; AY 2026-2027 (active) + 2 terms; grades 1–12.
- 9 subjects, 8 classes, 15 employees (8 teachers), 40 students (38 active) with guardians; one parent user linked to 2 children; one student user linked to Omar Ali.
- 14 school days × 8 classes of attendance history; ~1,500 attendance records; grade records per class-subject; assignments + submissions for the portal; scheduled exams.
- 4 fee types; 38 invoices (paid/partial/issued/overdue mix) + 31 payments; 5 expenses.
- 5 bilingual announcements, 6 events, 4 notifications; 12 role accounts (password `Faya@2026`, bcrypt-hashed).
- Only for a new empty database: `npm run seed` stops when `NODE_ENV` is `production` or when a user or school exists, and it never deletes anything. To start a demo over, point `DATABASE_URL` at a new database.
- A real school starts at `/setup` instead (`src/lib/setup.ts`), which creates the school, the roles, the grade levels and one administrator.

## 7. Migration to PostgreSQL (production)

1. `prisma/schema.prisma` → `provider = "postgresql"`, `DATABASE_URL="postgresql://…"`.
2. Money columns → optional `Decimal @db.Decimal(14,2)` refinement (API unchanged).
3. Optionally promote JSON-in-String columns to `Json`.
4. `npx prisma migrate dev` locally to generate the baseline migration; commit `prisma/migrations/`.
5. Production deploy uses `prisma migrate deploy` (see DEPLOYMENT.md); never run the seed there; open `/setup` on first install.
6. Verify: `npx prisma db push --skip-generate` must never be used against production (it can drift the migration history) — migrations only.

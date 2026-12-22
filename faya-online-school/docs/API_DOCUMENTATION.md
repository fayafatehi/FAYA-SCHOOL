# API_DOCUMENTATION.md — FAYA-Online-School

Base URL: `/api/v1` · Auth: JWT session cookie (`faya_session`, httpOnly) issued by `POST /auth/login` · Content-Type: `application/json` (except CSV exports).

## Envelope

Every JSON endpoint returns:

```json
{ "ok": true,  "data": { ... } }
{ "ok": false, "error": { "code": "FORBIDDEN", "message": "Insufficient permissions", "details": null } }
```

| HTTP | Codes |
|---|---|
| 200/201 | success |
| 400 | `INVALID_TOKEN` (QR check-in) |
| 401 | `UNAUTHENTICATED`, `MFA_EXPIRED`, `INVALID_CREDENTIALS`, `LOCKED` (423), `RATE_LIMITED` (429) |
| 403 | `FORBIDDEN` (missing permission), `DISABLED`, plus scoped denials (`Not your child`, own-class rule) |
| 404 | `NOT_FOUND` |
| 409 | `DUPLICATE` (unique constraint), `IN_USE`, `HAS_OUTSTANDING_FEES`, `SELF_LOCKOUT`, `ALREADY_SETTLED`, `INVALID_TRANSITION` / `ALREADY_ENROLLED` (admissions), `CONFLICT` (timetable clash), `SESSION_LOCKED` |
| 422 | `VALIDATION_ERROR` (zod `details`), `OVER_PAYMENT` |
| 500 | `INTERNAL` |

Common list query params: `page` (1-based), `pageSize` (≤100), `search`, `sortDir (asc|desc)` → response `meta: { total, page, pageSize, pages }`.

Permission column shows the RBAC key enforced by `guard()` (see `src/lib/rbac.ts` for role defaults).

## Auth

| Method & path | Permission | Body / notes |
|---|---|---|
| `POST /auth/login` | — (10/min/IP) | `{ email, password }` → `{ mfaRequired: false, roles }` + session cookie, or `{ mfaRequired: true }` + short-lived `faya_mfa` cookie. Failures increment lockout counter (5 → 15 min). |
| `POST /auth/mfa` | — | `{ code }` (6 digits) + `faya_mfa` cookie → issues session. |
| `POST /auth/logout` | session | clears cookies, audits LOGOUT. |
| `GET /auth/me` | session | current user `{ id, email, name, nameAr, roles, perms }`. |

## Students

| Method & path | Permission | Notes |
|---|---|---|
| `GET /students` | `students:read` | filters: `classId`, `status`; search across name (EN/AR) + studentNo. Returns class, grade level, primary guardian phone. |
| `POST /students` | `students:create` | `{ fullName, fullNameAr?, gender, dateOfBirth, nationality?, address?, bloodType?, medicalNotes?, status, classRoomId?, guardianName?, guardianPhone? }`. Generates `FAYA-STU-XXXX`; creates guardian link + Enrollment (active year) when class provided. |
| `GET /students/{id}` | `students:read` | full profile incl. guardians, enrollments, invoices. Parents limited to their children; `medicalNotes` only for `students:update` holders. |
| `PUT /students/{id}` | `students:update` | partial update; changing `classRoomId` upserts the Enrollment for the active year. |
| `DELETE /students/{id}` | `students:delete` | soft delete (status `WITHDRAWN`); blocked with 409 if unpaid invoices exist. |
| `POST /students/promote` | `students:update` | year rollover: `{ sourceYearId, targetYearId, mappings: [{ fromClassId, toClassId }] (min 1), minAttendancePct? (0-100, default 75), dryRun (default true), studentIds? }`. `dryRun=true` returns the per-student evaluation without writing; `dryRun=false` closes source enrollments (`COMPLETED`), upserts target enrollments and moves `currentClassRoomId` → `{ dryRun, promoted?, decisions, counts: { promote, heldBack, skipped } }`; each decision is `{ studentId, fullName, fullNameAr, fromClassId, toClassId, attendancePct, decision PROMOTE\|HELD_BACK\|SKIPPED, reason }`. 422 for unknown years, identical years, or no valid mappings. |
| `PATCH /students/{id}/status` | `students:update` | `{ status ACTIVE\|SUSPENDED\|WITHDRAWN\|GRADUATED\|TRANSFERRED, leavingReason? (≤200), leavingNote? (≤500) }` — keeps all records; leaving statuses stamp `leavingReason`/`leavingNote`/`leftAt`, detach the current class and close enrollments (`GRADUATED`/`WITHDRAWN`); re-activating restores the enrollment for the active year → `{ id, status }`. Same status → 409 `DUPLICATE`; unknown status → 422. |
| `POST /students/{id}/guardians` | `guardians:manage` | `{ fullName, fullNameAr?, relationship FATHER\|MOTHER\|OTHER, phone, email?, occupation?, isPrimary, custody? SOLE\|JOINT\|NONE, isEmergency? }` — creates the Guardian + link → 201 `{ id }` (link id). |
| `PATCH /students/{id}/guardians` | `guardians:manage` | `{ guardianId, isPrimary?, custody?, isEmergency? }` — updates the link flags; setting `isPrimary` clears it on the student's other guardians → `{ id }`. 404 when the link does not exist. |
| `DELETE /students/{id}/guardians?guardianId={gid}` | `guardians:manage` | unlinks guardian. |

## Admissions

Public funnel (no auth, rate limited per IP) plus the staff pipeline. Status lifecycle: `NEW → UNDER_REVIEW → INTERVIEW → APPROVED \| REJECTED`, then `APPROVED → ENROLLED` on conversion.

| Method & path | Permission | Notes |
|---|---|---|
| `GET /admissions` | `admissions:read` | pipeline list; filter `status`, standard paging (`pageSize` default 12); search across name (EN/AR), applicationNo, parent name/phone. → `{ meta, counts: { status: n }, items }`; items include `targetGradeLevel {id,name,nameAr} | null` and `convertedStudent { id, studentNo } | null`. |
| `POST /admissions` | — (public, 5/hour/IP) | `{ fullName, fullNameAr?, gender MALE\|FEMALE, dateOfBirth, nationality?, targetGradeLevelId?, previousSchool?, parentName, parentPhone, parentEmail?, notes? }` → 201 `{ id, applicationNo }` (`FAYA-ADM-NNNN`, status `NEW`); audited as a public-form create. 429 `RATE_LIMITED` when the IP quota is exceeded. |
| `GET /admissions/lookup` | — (public, 30/hour/IP) | no params → `{ gradeLevels, application: null }` (targets for the apply form). `?applicationNo=&phone=` tracks one application: both required (422 otherwise), phone compared digits-only, no match → 404 (prevents application-number enumeration). Returns limited fields only: `{ applicationNo, status, applicant, targetGrade {name,nameAr} | null, createdAt, decidedAt }`. |
| `PATCH /admissions/{id}` | `admissions:manage` | `{ status, reviewNotes? (≤500) }` moves the application through the lifecycle above; invalid move or unknown status → 409 `INVALID_TRANSITION`; 404 unknown id. Stamps `reviewedById`/`reviewedAt`, and `decidedAt` on APPROVED/REJECTED → `{ id, status }`. |
| `POST /admissions/{id}/enroll` | `admissions:manage` + `students:create` | converts an APPROVED application: `{ classRoomId?, guardianRelationship? FATHER\|MOTHER\|OTHER, custody? SOLE\|JOINT\|NONE }` → creates the student (`FAYA-STU-NNNN`, ACTIVE) with a primary guardian link, an Enrollment for the active year (when a class is given), and sets the application to `ENROLLED` → 201 `{ studentId, studentNo }`. Not approved / already converted → 409 `INVALID_TRANSITION` / `ALREADY_ENROLLED`; unknown class → 422. |

## Student documents & discipline

| Method & path | Permission | Notes |
|---|---|---|
| `GET /students/{id}/documents` | `students:read` | `{ items: [{ id, type, title, fileMime, fileSize, notes, verifyStatus, verifiedAt, createdAt }] }` (newest first). Parents limited to their children (403 otherwise). |
| `POST /students/{id}/documents` | `documents:manage` | multipart form-data: `file` (required, ≤10 MB; pdf/png/jpeg/webp/plain text), `type` (`BIRTH_CERT\|ID_CARD\|PHOTO\|PREV_REPORT\|VACCINATION\|TRANSFER_CERT\|OTHER`, default OTHER), `title` (2-120), `notes?` (≤300). Stored under `.data/uploads` → 201 `{ id }`; 422 on size/mime/type/title violations, 404 unknown student. |
| `PATCH /documents/{id}` | `documents:manage` | metadata edit `{ type?, title? (2-120), notes? (≤300) }`; `?decision=verify\|reject` stamps `verifyStatus` (`VERIFIED`/`REJECTED`) + `verifiedById`/`verifiedAt` → `{ id, verifyStatus }`. 404 unknown id; unknown `type` → 422. |
| `DELETE /documents/{id}` | `documents:manage` | removes the row and the stored file (path-traversal guarded to `.data/uploads`) → `{ id }`. |
| `GET /documents/{id}/file` | `students:read` | streams the stored file inline (`Content-Disposition: inline`, `Cache-Control: private, no-store`). Parents limited to their children; 404 when the record or file is missing; 403 on invalid file paths. |
| `GET /students/{id}/discipline` | `discipline:read` | history sorted by date desc → `{ items: [{ id, date, severity, category, description, action, parentNotified }] }`. Parents limited to their children. |
| `POST /students/{id}/discipline` | `discipline:manage` | `{ date (YYYY-MM-DD), severity? MINOR\|MODERATE\|SEVERE, category? DISRUPTION\|UNIFORM\|ABSENCE\|FIGHTING\|LATE\|ACADEMIC\|OTHER, description (3-500), action? (≤300), parentNotified? }` (severity defaults MINOR, category OTHER) → 201 `{ id }`. `parentNotified` also notifies linked guardian portal users (WARNING). |
| `PATCH /discipline/{id}` | `discipline:manage` | partial edit of `severity`/`category`/`description`/`action`/`parentNotified` → `{ id }`. Non-admin roles may only edit records they reported (403 otherwise); 404 unknown id. |
| `DELETE /discipline/{id}` | `students:update` | hard delete → `{ id }` (guarded by `students:update`, not `discipline:manage`). |

## Staff

| Method & path | Permission | Notes |
|---|---|---|
| `GET /staff` | `staff:read` | `teachers=1` filters teaching staff; search over name/no/position. |
| `POST /staff` | `staff:create` | `{ fullName, fullNameAr?, position, departmentId?, qualification?, specialization?, hireDate, phone?, email?, isTeacher, status }` → `FAYA-EMP-XXXX`. |
| `GET /staff/{id}` | `staff:read` | profile + homeroom classes + class-subject assignments. |
| `PUT /staff/{id}` | `staff:update` | partial update. |
| `DELETE /staff/{id}` | `staff:delete` | soft delete (`TERMINATED`). |

## Staff attendance & leave (HR)

| Method & path | Permission | Notes |
|---|---|---|
| `GET /staff-attendance?date=YYYY-MM-DD` | `hr:read` | day roster of ACTIVE employees (`date` defaults today) with each employee's existing `{ status, checkInAt, checkOutAt, note } | null`. |
| `POST /staff-attendance` | `hr:manage` | `{ date (YYYY-MM-DD), records: [{ employeeId, status PRESENT\|ABSENT\|LATE\|LEAVE\|REMOTE, checkInAt? "HH:mm", checkOutAt? "HH:mm", note? (≤200) }] (min 1) }` — upserts one row per employee/day (`employeeId_date`); unknown employees are skipped; ABSENT/LEAVE clear the times, otherwise they default to 08:00 / 15:00 → `{ saved }`. |
| `GET /leave-requests?status=&page=&pageSize=` | session | employees see their own requests; `hr:read` holders see all and get `canApprove: true`. 403 when the caller has no employee profile and no `hr:read`. Paginated `{ meta, canApprove, items }` with embedded employee summary (`fullName`, `employeeNo`, `position`). |
| `POST /leave-requests` | session (employee profile) | `{ type? ANNUAL\|SICK\|UNPAID\|MATERNITY\|EMERGENCY, startDate (YYYY-MM-DD), endDate, reason? (≤300) }` → 201 `{ id }` (status `PENDING`). 422 when end < start or the span exceeds 60 days; 403 without a linked employee profile. |
| `PATCH /leave-requests/{id}` | `hr:manage` | `{ status APPROVED\|REJECTED }`; already decided → 409 `DUPLICATE`; 404 unknown id. APPROVED auto-fills `EmployeeAttendance` with `LEAVE` days (Fri/Sat skipped, ≤60 days) → `{ id, status }`. |

## Academic setup

| Method & path | Permission | Notes |
|---|---|---|
| `GET /academic-years` | `academic:read` | years with terms + class counts. |
| `POST /academic-years` | `academic:manage` | `{ name, nameAr?, startDate, endDate, isActive }`; activating deactivates others. |
| `PUT /academic-years/{id}` | `academic:manage` | update / activate. |
| `DELETE /academic-years/{id}` | `academic:manage` | hard delete only when no classes/enrollments (409 otherwise). |
| `POST /terms` | `academic:manage` | `{ academicYearId, name, nameAr?, startDate, endDate, isActive }`. |
| `PUT /terms?id=` / `DELETE /terms?id=` | `academic:manage` | activate/update/delete (409 if exams/grades exist). |
| `GET /subjects` | `subjects:read` | includes class-subject usage counts. |
| `POST /subjects` | `subjects:manage` | `{ code, name, nameAr, weeklyHours }` (unique per school). |
| `PUT /subjects` | `subjects:manage` | `{ id, name?, nameAr?, weeklyHours?, isActive? }`. |
| `DELETE /subjects?id=` | `subjects:manage` | deactivates when referenced. |
| `GET /classes` | `classes:read` | active-year classes with grade level, homeroom teacher, class-subjects (+teachers), timetable slots, active enrollment count. |
| `POST /classes` | `classes:manage` | `{ gradeLevelId, section, capacity, homeroomTeacherId? }` → auto name `Grade {n} - {section}`. |
| `PUT /classes` / `DELETE /classes?id=` | `classes:manage` | update/deactivate/delete (deactivates when enrolled students exist). |
| `POST /classes/{id}/subjects` | `classes:manage` | assign/upsert `{ classRoomId, subjectId, teacherId? }`. |
| `DELETE /classes/{id}/subjects?id={classSubjectId}` | `classes:manage` | removes assignment. |

## Timetable

Weekly slots (`TimetableSlot`); `dayOfWeek` 0=Sunday … 6=Saturday (school week Sun–Thu).

| Method & path | Permission | Notes |
|---|---|---|
| `GET /timetable?classRoomId=` / `?teacherId=` | `timetable:read` | one of the two params is required (422 otherwise) → `{ items }` sorted by day then start time; each slot carries `subject`/`subjectAr`/`subjectCode`, `teacherId`/`teacherName`/`teacherNameAr`, `className`/`classNameAr`, `classSubjectId`, `room`. |
| `POST /timetable` | `timetable:manage` | `{ classRoomId, classSubjectId, dayOfWeek (0-6), startTime "HH:mm", endTime "HH:mm", room? (≤40) }`; `classSubjectId` must belong to `classRoomId` (422). Rejects overlapping slots on the same day for the same class or the same teacher → 409 `CONFLICT` with details `{ reason: CLASS\|TEACHER, withSlotId }` → 201 `{ id }`. |
| `DELETE /timetable/{id}` | `timetable:manage` | removes the slot (404 unknown) → `{ id }`. |

## Attendance

| Method & path | Permission | Notes |
|---|---|---|
| `GET /attendance/sessions?classRoomId&date` | `attendance:read` | `{ session|null, roster }` — roster = active enrollments sorted by name; session records include `status`, `note`, `checkInAt`, `minutesLate`, `approvalStatus`. |
| `POST /attendance/sessions` | `attendance:mark` | `{ classRoomId, date (YYYY-MM-DD), note? (≤300), records: [{ studentId, status PRESENT\|ABSENT\|LATE\|EXCUSED, note? (≤200) }] (min 1) }`. Upserts session + replaces records, carrying over QR check-in data (`checkInAt`/`minutesLate`) so student self check-ins survive resubmission. Teachers restricted to their own classes (homeroom or subject assignment); 404 unknown class. Every submitted `studentId` must have an ACTIVE enrollment in the class and no duplicates within the request; otherwise 422 `VALIDATION_ERROR` with `{ studentIds }`. |
| `GET /attendance/qr?classRoomId&date` | `attendance:mark` | daily self check-in QR → `{ token, payload, dataUrl, classRoomId, date }` (`dataUrl` = PNG data URL encoding `${APP_URL}/check-in?token=…`; `date` defaults today). Token is a signed `v1.<classRoomId>.<date>.<hmac>` string valid only for that class and day. 404 unknown class; 422 missing `classRoomId`. |
| `POST /attendance/checkin` | session (STUDENT role) | `{ token (10-200) }` → creates/reuses the OPEN daily session for the token's class and upserts the student's record `PRESENT` or `LATE` (thresholds from the `attendance` setting: `dayStartTime` default 07:45, `lateAfterMinutes` default 15) → `{ status, checkInAt, minutesLate, checkedIn: true }`. Bad/expired token → 400 `INVALID_TOKEN`; token of another class or no student profile → 403; locked session → 409 `SESSION_LOCKED`. |
| `GET /attendance/absences?approvalStatus=` | `attendance:approve` | approval queue (default `PENDING`), latest 100 by session date desc: `{ items: [{ id, student {id,studentNo,fullName,fullNameAr}, date, className, classNameAr, status, absenceReason, note, approvalStatus }] }`. |
| `PATCH /attendance/absences/{id}` | `attendance:approve` | `{ decision APPROVED\|REJECTED, reason? (≤200) }`; already decided → 409 `DUPLICATE`; 404 unknown record. APPROVED flips the record to `EXCUSED`, stamps `approvedById`, and notifies linked guardian users → `{ id, approvalStatus }`. |
| `GET /attendance/summary?month=YYYY-MM&classRoomId=` | `attendance:read` | per-student totals for the month (defaults to the current month) over active-year enrollments → `{ month, items: [{ studentId, studentNo, fullName, fullNameAr, className, classNameAr, gradeLevel, present, late, absent, excused, total, rate }] }`; `rate = (present + late) / (total − excused)` rounded to 0.1%, null when the denominator is 0. |

## Users & roles

| Method & path | Permission | Notes |
|---|---|---|
| `GET /users` | `users:read` | list with roles, MFA flag, last login. |
| `POST /users` | `users:create` | `{ email, password (≥8), fullName, fullNameAr?, locale, roleKeys[] }` — role keys validated against the RBAC baseline. |
| `PUT /users/{id}` | `users:update` | partial update + `roleKeys` replacement + optional `password` reset (audited as `passwordReset`). |
| `DELETE /users/{id}` | `users:delete` | deactivates (audit history preserved); cannot delete self. |
| `GET /roles` | `roles:read` | `{ catalog, roles[] }` — catalog = full permission list; roles include effective `permissionKeys` and user counts. |
| `PUT /roles/{id}` | `roles:manage` | `{ permissionKeys[] }` — replaces the role's permissions. |

## Finance

| Method & path | Permission | Notes |
|---|---|---|
| `GET /finance?kind=summary` | `finance:read` | `{ invoicedTotal, paidTotal, expensesTotal, invoiceCount }`. |
| `GET /finance?kind=fee-types` | `finance:read` | fee types with usage counts. |
| `GET /finance?kind=expenses` | `finance:read` | latest 100 expenses. |
| `GET /finance` | `finance:read` | invoices (paginated; filters `status`, `studentId`, `search`) with embedded payments. |
| `POST /finance?kind=fee-types` | `finance:manage` | `{ code, name, nameAr, amount, frequency }`. |
| `POST /finance?kind=invoice` | `finance:manage` | `{ studentId, dueDate?, discount, notes?, items[] }` → server computes `subtotal/total`, issues `INV-YYYY-NNNN`. |
| `POST /finance` (payment) | `finance:manage` | `{ invoiceId, amount, method, reference?, note? }` → `RCP-YYYY-NNNN`; rejects over-payment (422) and settled invoices (409); derives `PARTIALLY_PAID`/`PAID`. |
| `POST /finance?kind=expenses` | `finance:manage` | `{ category, description, amount, spentAt? }`. |
| `DELETE /finance?kind=fee-types|expenses&id=` | `finance:manage` | fee types deactivate when referenced. |

## Announcements · Calendar · Notifications

| Method & path | Permission | Notes |
|---|---|---|
| `GET /announcements` | `announcements:read` | latest 100, pinned first, with author. |
| `POST /announcements` | `announcements:manage` | bilingual `{ title, titleAr, body, bodyAr, audience, pinned }`. |
| `PUT /announcements` / `DELETE /announcements?id=` | `announcements:manage` | update / delete. |
| `GET /events?upcoming=1` | `calendar:read` | calendar events (type EXAM/HOLIDAY/MEETING/ACTIVITY/DEADLINE), latest 100 ordered by `startAt` asc; `upcoming=1` filters to `startAt ≥ now`. Returns the event rows directly. |
| `POST /events` | `calendar:manage` | `{ title (2-160), titleAr? (≤160), description? (≤1000), type?, startAt, endAt?, location? (≤120), audience? ALL\|TEACHERS\|STUDENTS\|PARENTS }` (type defaults ACTIVITY, audience ALL) → 201 `{ id }`. |
| `DELETE /events?id=` | `calendar:manage` | delete by id → `{ id }`; missing id → 422. |
| `POST /notifications/read` | session | `{ ids[] }` marks own notifications read (scoped to owner). |

## Reports (CSV, UTF-8 BOM)

| Method & path | Permission | Content |
|---|---|---|
| `GET /reports/students` | `students:export` | all students: ID, names, gender, status, class, guardian phone. |
| `GET /reports/attendance` | `attendance:export` | 30-day per-student counts + rate. |
| `GET /reports/finance` | `finance:export` | unpaid/partial/overdue invoices with balances. |
| `GET /reports/staff` | `staff:read` | employee directory. |

All exports are audited (`EXPORT` action with row counts).

## Settings · Audit

| Method & path | Permission | Notes |
|---|---|---|
| `GET /settings` | `settings:read` | school profile + active year/term. |
| `PUT /settings` | `settings:manage` | school profile fields (bilingual names, timezone, default locale, contact). |
| Audit listing | `audit:read` | rendered server-side on `/admin/audit` (table query, not a REST endpoint). |

## Versioning & docs

- All handlers validate input with zod and normalize errors through `handle()`; behavior is asserted by unit tests (`tests/`) and smoke e2e (`e2e/smoke.spec.ts`).
- Additive changes only within `/api/v1`; breaking changes will be versioned (`/api/v2`).

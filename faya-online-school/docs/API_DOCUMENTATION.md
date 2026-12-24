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

## Setup · Invitations

| Endpoint | Permission | Notes |
|---|---|---|
| `POST /setup` | the server's `SETUP_KEY` | `{ setupKey, schoolName, schoolNameAr, firstGrade, lastGrade, fullName, email, password (≥10, letter + digit), locale? }` → 201 `{ email }`. Once, on a database with no user and no school: 403 `WRONG_SETUP_KEY`, 409 `ALREADY_SET_UP`, 503 `SETUP_KEY_MISSING`. |
| `GET /invitations` | any right to invite | links not used yet and guardians waiting for approval. |
| `POST /invitations` | `students:update` (STUDENT), `guardians:manage` (GUARDIAN), `staff:update` + `users:create` (EMPLOYEE) | `{ kind, recordId, roleKey? }` → 201 `{ id, path, expiresAt }`. `path` is shown only here, works once and for 7 days. `roleKey` is for staff who do not teach. |
| `PATCH /invitations/{id}` | as above | `{ action REVOKE\|APPROVE\|DECLINE }`. A guardian sees a child only after APPROVE. |
| `POST /invitations/accept` | the link | `{ token, email, password }` for a new login, or `{ token, useMyLogin: true }` while signed in → 201 `{ waiting }`; 410 `LINK_NOT_VALID`, 409 `EMAIL_IN_USE`. |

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
| `GET /terms?academicYearId=` | `dashboard:read` | term list for portal pickers (any session); active terms first, then by startDate asc. |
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

## Learning (assignments · courses · lessons)

Portal-scoped: a teacher's scope = classes they teach (homeroom or class-subject assignment); students see their ACTIVE class, parents their children's classes; admin-family roles (SUPER_ADMIN, SCHOOL_ADMIN, PRINCIPAL, ACADEMIC_MANAGER) are unrestricted. STUDENT/PARENT sessions reach `assignments:read` / `lms:read` routes through a scoped fallback without holding the permission (other denied roles get the guard's 403); `assignments:grade` is TEACHER-only with the same admin fallback.

| Method & path | Permission | Notes |
|---|---|---|
| `GET /assignments?classRoomId=&studentId=&upcoming=1` | `assignments:read` (portal fallback) | teacher: own + own classes' assignments; student: own class with inline `mySubmission` (status, submittedAt, late, score, feedback, content/fileUrl for resubmission prefill); parent: children's classes with per-child `mySubmissions` (no submission → `PENDING`); `studentId` must be their child (403 otherwise); admin: all. `upcoming=1` filters `dueDate ≥ now`; sorted by dueDate asc, nulls last. Items carry classRoom/subject/teacherName, `submissionCount`, `canManage`/`canGrade`. |
| `POST /assignments` | `assignments:manage` | `{ classRoomId, subjectId, title (1-150), titleAr? (≤150), description? (≤2000), dueDate? (ISO), maxScore? (1-1000, default 100) }`. Teachers must teach the class and the subject in it (403 otherwise); admins validate class/subject (404) → 201 `{ id }`. |
| `PATCH /assignments/{id}` | `assignments:manage` | partial `{ title?, titleAr?, description?, dueDate?, maxScore?, status DRAFT\|PUBLISHED\|CLOSED? }`; teachers only assignments they authored, admins any → `{ id }`. |
| `DELETE /assignments/{id}` | `assignments:manage` | same ownership rule; submissions cascade → `{ id }`. |
| `GET /assignments/{id}/submissions` | `assignments:grade` (admin fallback) | teacher limited to classes they teach; full ACTIVE roster merged with submissions — non-submitters appear as `status: "PENDING"` → `{ items: [{ studentId, studentNo, fullName, fullNameAr, status, submittedAt, late, score, feedback, content, fileUrl }] }`. |
| `POST /assignments/{id}/submissions` | `assignments:read` (STUDENT role) | multipart form-data: `content` (text ≤5000 chars) and/or `file` (≤10 MB; ext allowlist pdf/png/jpg/jpeg/webp/doc/docx/txt) — at least one required (422). CLOSED assignment → 422 `VALIDATION_ERROR`; own class only (403). Upserts the submission; re-submitting a GRADED one returns it to `PENDING` for re-grading → `{ submittedAt, late }`. |
| `PATCH /assignments/{id}/submissions/{studentId}` | `assignments:grade` (admin fallback) | `{ score? (≥0, ≤ assignment.maxScore else 422), feedback? (≤1000) }`; the student must be an ACTIVE enrollee of the assignment's class (422 with `{ studentIds }`); grading a roster student without a submission creates the row; a score sets status GRADED. Bilingual notification to the student user + every guardian user → `{ id }`. |
| `GET /courses?classRoomId=&status=` | `lms:read` (portal fallback) | teacher: own courses (any status) + PUBLISHED courses of their classes; student: PUBLISHED of own class + school-wide (`classRoomId null`); parent: PUBLISHED of children's classes + school-wide; admin: all. Items include classRoom/subject/teacherName and `lessonCount`. |
| `POST /courses` | `lms:manage` | `{ classRoomId?, subjectId, title (1-150), titleAr? (≤150), description? (≤2000), status DRAFT\|PUBLISHED (default DRAFT) }`. Teachers must teach the subject (in that class when `classRoomId` is given; anywhere for school-wide courses); admins validate class/subject (404) → 201 `{ id }`. |
| `GET /courses/{id}` | `lms:read` (portal fallback) | detail with lessons in `orderIndex` order. `DRAFT` courses are hidden from students/parents (404); students/parents additionally limited to PUBLISHED own-class/school-wide courses; teachers see their own courses or PUBLISHED ones in classes they teach. |
| `PATCH /courses/{id}` | `lms:manage` | partial `{ classRoomId?, subjectId?, title?, titleAr?, description?, status? }`; teacher ownership enforced and teacher scoping re-validated on the effective class/subject pair → `{ id }`. |
| `DELETE /courses/{id}` | `lms:manage` | teacher-owned / admin; lessons cascade → `{ id }`. |
| `POST /courses/{id}/lessons` | `lms:manage` | `{ title (1-150), titleAr?, content? (≤20000), videoUrl? (URL ≤500), materialUrl? (URL ≤500), orderIndex? }` — course owner or admin; `orderIndex` defaults to append after the last lesson → 201 `{ id }`. |
| `PATCH /lessons/{id}` | `lms:manage` | partial edit incl. `orderIndex`; course owner or admin → `{ id }`. |
| `DELETE /lessons/{id}` | `lms:manage` | course owner or admin → `{ id }`. |

## Exams · Grades · Report cards

| Method & path | Permission | Notes |
|---|---|---|
| `GET /exams?termId=&classRoomId=&studentId=` | `exams:read` (portal fallback) | role-scoped schedule, latest 100 by examDate asc: teacher = own classes; student = own class; parent = children's classes (`studentId` must be their child, 403 otherwise); students/parents forced to `status SCHEDULED\|PUBLISHED`; admin = all. Items: title/titleAr, type, examDate, durationMin, totalScore, status, classRoom, subject. |
| `GET /grades?termId=&classSubjectId=\|studentId=` | `grades:read` | dual shape. Teacher/admin (`classSubjectId` required): grade sheet `{ classSubject, students: [{ studentId, studentNo, fullName, fullNameAr, records: [{ id, type, score, maxScore, note }] }] }` — teachers only subjects they teach. Student/parent: flat `{ items: [{ id, type, score, maxScore, note, subject, classRoom, createdAt }] }` for self / own child (`studentId` required for parents). `termId` + one of the two params required (422). |
| `POST /grades` | `grades:manage` | bulk entry `{ termId, classSubjectId, type QUIZ\|TEST\|HOMEWORK\|PARTICIPATION\|PROJECT, items: [{ studentId, score (≥0), maxScore (≥1, default 100), note? (≤200) }] (min 1) }`; teachers only subjects they teach (`enteredById` stamped). Duplicate `studentId`s, non-ACTIVE enrollees, or `score > maxScore` → 422 with `{ studentIds }` → `{ created }`. |
| `DELETE /grades/{id}` | `grades:manage` | teachers delete only records they entered (`enteredById`), admins any → `{ id }`. |
| `GET /report-cards?studentId=&termId=` | `grades:read` | student = self; teacher = only students actively enrolled in their classes (`studentId` required); parent = own child (defaults to the primary child); admin-family unrestricted. Students/parents see published cards only (`publishedAt` set). Each card adds `lines` = per-subject averages over the term's GradeRecords: `{ classSubjectId, subject, recordCount, average }` (mean percentage, 1 decimal). |
| `POST /report-cards/generate` | `grades:manage` | `{ termId, classRoomId }` — generates/regenerates a card for every ACTIVE-enrolled student from that class's term GradeRecords (students with zero records are skipped); ranked by average percentage, ties share rank; cards stay unpublished on create and `publishedAt` is preserved on regenerate; teachers scoped to their own classes → `{ generated }`. |

## Attendance

| Method & path | Permission | Notes |
|---|---|---|
| `GET /attendance/sessions?classRoomId&date` | `attendance:read` | `{ session|null, roster }` — roster = active enrollments sorted by name; session records include `status`, `note`, `checkInAt`, `minutesLate`, `approvalStatus`. |
| `POST /attendance/sessions` | `attendance:mark` | `{ classRoomId, date (YYYY-MM-DD), note? (≤300), records: [{ studentId, status PRESENT\|ABSENT\|LATE\|EXCUSED, note? (≤200) }] (min 1) }`. Upserts the session and updates each record in place, in one transaction: absence reason, approval, check-in and check-out stay. Records of students not in the list stay too. Teachers restricted to their own classes (homeroom or subject assignment); 404 unknown class. Every submitted `studentId` must have an ACTIVE enrollment in the class and no duplicates within the request; otherwise 422 `VALIDATION_ERROR` with `{ studentIds }`. |
| `GET /attendance/qr?classRoomId&date` | `attendance:mark` | daily self check-in QR → `{ token, payload, dataUrl, classRoomId, date }` (`dataUrl` = PNG data URL encoding `${APP_URL}/check-in?token=…`; `date` defaults today). Token is a signed `v1.<classRoomId>.<date>.<hmac>` string valid only for that class and day. 404 unknown class; 422 missing `classRoomId`. |
| `POST /attendance/checkin` | session (STUDENT role) | `{ token (10-200) }` → creates/reuses the OPEN daily session for the token's class and upserts the student's record `PRESENT` or `LATE` (thresholds from the `attendance` setting: `dayStartTime` default 07:45, `lateAfterMinutes` default 15) → `{ status, checkInAt, minutesLate, checkedIn: true }`. Bad/expired token → 400 `INVALID_TOKEN`; token of another class or no student profile → 403; locked session → 409 `SESSION_LOCKED`. |
| `GET /attendance/absences?approvalStatus=` | `attendance:approve` | approval queue (default `PENDING`), latest 100 by session date desc: `{ items: [{ id, student {id,studentNo,fullName,fullNameAr}, date, className, classNameAr, status, absenceReason, note, approvalStatus }] }`. |
| `PATCH /attendance/absences/{id}` | `attendance:approve` | `{ decision APPROVED\|REJECTED, reason? (≤200) }`; already decided → 409 `DUPLICATE`; 404 unknown record. APPROVED flips the record to `EXCUSED`, stamps `approvedById`, and notifies linked guardian users → `{ id, approvalStatus }`. |
| `GET /attendance/summary?month=YYYY-MM&classRoomId=` | `attendance:read` | per-student totals for the month (defaults to the current month) over active-year enrollments → `{ month, items: [{ studentId, studentNo, fullName, fullNameAr, className, classNameAr, gradeLevel, present, late, absent, excused, total, rate }] }`; `rate = (present + late) / (total − excused)` rounded to 0.1%, null when the denominator is 0. |

## Users & roles

| Method & path | Permission | Notes |
|---|---|---|
| `GET /users` | `users:read` | list with roles, MFA flag, last login. |
| `POST /users` | `users:create` | `{ email, password (≥8), fullName, fullNameAr?, locale, roleKeys[] }` — role keys validated against the RBAC baseline; a role may do no more than your own. |
| `PUT /users/{id}` | `users:update` | partial update + `roleKeys` replacement + optional `password` reset (audited as `passwordReset`). Only a super administrator may edit a super administrator, and nobody changes their own roles. |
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
| `GET /notifications?unread=1` | `dashboard:read` | own notifications, latest 50 (newest first) + `unreadCount` → `{ unreadCount, items }`; `unread=1` returns unread only. |
| `PATCH /notifications/{id}/read` | `dashboard:read` | stamps `readAt` on one own notification (owner-scoped, 403 otherwise) → `{ id, readAt }`. |
| `PATCH /notifications/read-all` | `dashboard:read` | marks every own unread notification read → `{ updated }`. |
| `GET /messages?box=inbox\|sent` | `dashboard:read` | latest 100 of the box (default `inbox`) with resolved `sender`/`recipient` `{ id, name }` objects (plus legacy `other`) and an `unread` flag on inbox items. |
| `POST /messages` | `dashboard:read` | `{ recipientId, subject (1-150), body (1-4000) }` — policy-checked via `canMessage()`: exactly one side must be a TEACHER and the other a PARENT/STUDENT of a class that teacher teaches; `SCHOOL_ADMIN` bypasses the pair check; breach → 403. Unknown recipient → 404. Creates a Notification for the recipient → 201 `{ id }`. |
| `GET /messages/contacts` | `dashboard:read` | role-scoped contact directory `{ items: [{ id, name, role }] }` (cap 200): teacher = parents/students (with portal accounts) of their classes; parent/student = teachers of their classes; admin-family = all profiled teachers/parents/students (80 per group); other staff roles get an empty list. |
| `PATCH /messages/{id}` | `dashboard:read` | `{ action: "read" }` — recipient only stamps `readAt` (403 otherwise) → `{ readAt }`. |

## Appointments · Permission requests

Appointment lifecycle: `PENDING → APPROVED | DECLINED | RESCHEDULED → COMPLETED`, enforced per actor by `allowedAppointmentTransitions()`: a teacher moves PENDING (approve/decline/reschedule), decides a RESCHEDULED (approve/decline) and completes an APPROVED; the parent only responds APPROVED\|DECLINED to a RESCHEDULED; admin-family may move to any other status. Invalid transitions → 403.

| Method & path | Permission | Notes |
|---|---|---|
| `GET /appointments?status=` | `dashboard:read` | teacher = own (via employee profile), parent = own, admin-family (SUPER_ADMIN, SCHOOL_ADMIN, PRINCIPAL, ACADEMIC_MANAGER) = all; other roles 403. Latest 200 by preferredAt desc with teacher/parent/student objects → `{ items }`. |
| `POST /appointments` | `dashboard:read` (PARENT only) | `{ teacherId, studentId?, preferredAt (ISO, must be in the future → 422), reason (1-500) }` — the teacher must teach one of the parent's children's classes (403 otherwise); `studentId` must be their child and in that teacher's classes. Creates `PENDING` and notifies the teacher → 201 `{ id }`. |
| `PATCH /appointments/{id}` | `dashboard:read` | `{ status, proposedAt? (teacher/admin only — proposes a new time), responseNote? (≤300) }`; the actor is resolved as the appointment's teacher, its parent, or admin-family (SUPER_ADMIN, SCHOOL_ADMIN, PRINCIPAL, ACADEMIC_MANAGER, HR_MANAGER; 403 otherwise); stamps `decidedAt` and notifies the counterpart(s) → `{ id, status, proposedAt, decidedAt }`. |
| `GET /permission-requests?status=` | `dashboard:read` | parent = own requests; deciders = the roles holding `students:update` in rbac.ts (SUPER_ADMIN, SCHOOL_ADMIN, ADMISSION_OFFICER) see all; others 403. Latest 200 by createdAt desc with student/requester/decidedBy objects → `{ items }`. |
| `POST /permission-requests` | `dashboard:read` (PARENT only) | `{ studentId, type EARLY_PICKUP\|LEAVE\|VISITOR\|OTHER, details? (≤1000) }` — own children only (403) → 201 `{ id }` (status PENDING). |
| `PATCH /permission-requests/{id}` | `students:update` | `{ status APPROVED\|REJECTED, decisionNote? (≤300) }` — PENDING only (already decided → 409 `CONFLICT`); stamps `decidedById`/`decidedAt` and notifies the requester → `{ id, status }`. |

## Portal

| Method & path | Permission | Notes |
|---|---|---|
| `GET /portal/summary` | `dashboard:read` | role-aware dashboard payload; precedence TEACHER > STUDENT > PARENT for multi-role sessions. Teacher: classes (active counts, `isHomeroom`), today's timetable lessons, `ungradedCount`, `pendingAppointments`, unread counters. Student: profile + current class, 30-day `attendanceRate`, 5 upcoming assignments (with own submission status) and exams (SCHEDULED\|PUBLISHED), 5 recent grades. Parent: per child — outstanding balance (unpaid, non-cancelled invoices), absences this month, attendance rate, 3 upcoming assignments, 3 recent grades. Other staff: `{ role: "ADMIN", unreadMessages, unreadNotifications }`. |
| `GET /portal/fees?studentId=` | `dashboard:read` (PARENT only) | one child's invoices (with computed `balance`) + latest 50 payments received through them; defaults to the first/primary child; non-parent → 403; no children linked → 404. |
| `GET /portal/absences?studentId=&months=` | `dashboard:read` | parent (own child; defaults primary) or student (self only): zero-filled monthly buckets `{ month, present, late, absent, excused, rate }` for the last N months (1-12, default 3) + latest 20 records (date, status, minutesLate, absenceReason, approvalStatus). |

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

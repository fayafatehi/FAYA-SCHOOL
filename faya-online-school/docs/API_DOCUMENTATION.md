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
| 401 | `UNAUTHENTICATED`, `MFA_EXPIRED`, `INVALID_CREDENTIALS`, `LOCKED` (423), `RATE_LIMITED` (429) |
| 403 | `FORBIDDEN` (missing permission), `DISABLED`, plus scoped denials (`Not your child`, own-class rule) |
| 404 | `NOT_FOUND` |
| 409 | `DUPLICATE` (unique constraint), `IN_USE`, `HAS_OUTSTANDING_FEES`, `SELF_LOCKOUT`, `ALREADY_SETTLED` |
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
| `POST /students/{id}/guardians` | `guardians:manage` | `{ fullName, fullNameAr?, relationship, phone, email?, occupation?, isPrimary }`. |
| `DELETE /students/{id}/guardians?guardianId={gid}` | `guardians:manage` | unlinks guardian. |

## Staff

| Method & path | Permission | Notes |
|---|---|---|
| `GET /staff` | `staff:read` | `teachers=1` filters teaching staff; search over name/no/position. |
| `POST /staff` | `staff:create` | `{ fullName, fullNameAr?, position, departmentId?, qualification?, specialization?, hireDate, phone?, email?, isTeacher, status }` → `FAYA-EMP-XXXX`. |
| `GET /staff/{id}` | `staff:read` | profile + homeroom classes + class-subject assignments. |
| `PUT /staff/{id}` | `staff:update` | partial update. |
| `DELETE /staff/{id}` | `staff:delete` | soft delete (`TERMINATED`). |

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

## Attendance

| Method & path | Permission | Notes |
|---|---|---|
| `GET /attendance/sessions?classRoomId&date` | `attendance:read` | `{ session|null, roster }` — roster = active enrollments sorted by name. |
| `POST /attendance/sessions` | `attendance:mark` | `{ classRoomId, date (YYYY-MM-DD), note?, records: [{ studentId, status PRESENT\|ABSENT\|LATE\|EXCUSED, note? }] }`. Upserts session + replaces records. Teachers restricted to their own classes (homeroom or subject assignment). |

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
| `GET /events?upcoming=1` | `calendar:read` | calendar events (type EXAM/HOLIDAY/MEETING/ACTIVITY/DEADLINE). |
| `POST /events` / `DELETE /events?id=` | `calendar:manage` | create/delete. |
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

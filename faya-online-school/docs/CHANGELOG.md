# Changelog

All notable changes to the **FAYA-Online-School** project (bilingual Arabic RTL / English LTR
School Management System + LMS) are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html), and dates use the Asia/Aden
timezone.

---

## [0.2.0] — 2026-12-22

Phase 4 delivery: Student and Academic Management (online admissions, student records,
timetable, attendance, staff time tracking, calendar, and portal expansions). Later phases
remain listed as planned below.

### Added

#### Admissions
- Public admission application page `/apply` (Arabic-first RTL, English toggle) with validated
  submit, reference number issuance (`FAYA-ADM-YYYY-NNNN`), and an inline application-status
  tracker backed by a public rate-limited lookup endpoint (`POST /api/v1/admissions/lookup`,
  reference + phone match).
- Admissions pipeline management: filterable pipeline views, review workflow with state machine
  (`src/lib/admissions-state.ts`), interview/approve/reject notes, and enrollment conversion
  (`POST /api/v1/admissions/[id]/enroll`) creating the student, guardian links, and enrollment
  in one transaction.

#### Student records
- Guardian management with relationship types, custody and emergency-contact fields
  (`/api/v1/students/[id]/guardians`).
- Student document upload, classification and verification workflow with permission-gated file
  download (`/api/v1/documents/[id]/file`).
- Disciplinary records with category, action and follow-up tracking.
- Student promotion engine with grade-mapping suggestions, preview, bulk processing and grade
  retention (held-back students are re-enrolled in the target year at the same grade)
  (`POST /api/v1/students/promote`).
- Transfer-out and withdrawal workflow with record retention
  (`PATCH /api/v1/students/[id]/status`).
- Permission-gated medical information surfaces on student profiles.

#### Timetable
- Weekly timetable editor with class/teacher/room conflict detection (`src/lib/timetable.ts`,
  `/api/v1/timetable`), admin page `/admin/timetable` (Sun–Thu grid, conflict toasts in both
  languages).

#### Attendance
- Attendance sessions with QR check-in: HMAC token generation (`src/lib/qr.ts`), public
  `/check-in` page for students, token+role validated check-in endpoint.
- Absence workflow with reasons and approve/reject decisions (`/api/v1/attendance/absences`).
- Monthly attendance summaries with percentages excluding excused absences
  (`/api/v1/attendance/summary`).

#### Staff and HR
- Daily staff attendance roster recording (`/api/v1/staff-attendance`).
- Leave request submission and approve/reject workflow (`/api/v1/leave-requests`).

#### Calendar and portal
- Academic calendar events (`/api/v1/events`, admin `/admin/calendar`).
- Portal expansion: students and parents see read-only timetable and events.

#### Tests
- 4 new Jest suites (admissions state machine, promotion engine, QR tokens, timetable
  conflicts) bringing unit tests to 8 suites / 54 tests; 5 new Playwright E2E scenarios
  covering the public apply flow (EN+RTL), application tracking, check-in token validation,
  admin timetable render, and lookup rejection.

### Changed
- Removed `cacheComponents` from `next.config.ts`: every route resolves session/locale from
  cookies, so all routes render dynamically (fixes the `/_not-found` prerender failure).
- ESLint config disables the `react-hooks/set-state-in-effect` heuristic for this app's
  intentional fetch-on-mount `load()` pattern.

### Fixed
- Attendance and staff-attendance status buttons rendered without labels because dynamically
  built i18n keys used capitalized cases; keys now resolve the lowercase dictionary entries.
- Admission status labels (e.g. "Under review") resolve correctly in the pipeline, filters,
  badges and the public tracker.
- Added missing "Transferred" student-status label; guardian relationship labels use existing
  dictionary keys instead of raw enums.
- Promotion now enrolls retained (held-back) students into the target academic year.
- Attendance submissions validate student IDs against the class roster; duplicate submissions
  are rejected.
- Timetable conflict detection now includes room double-booking.
- Check-in after an approved absence resets the approval state.
- Editing a transferred student no longer fails validation.
- Portal attendance percentage now uses the same excused-exclusion formula as admin summaries.
- Public admission/student create endpoints validate dates strictly (422 instead of 500 on
  malformed input) and sequential reference generation retries on unique-constraint collisions.

---

## [0.1.0] — 2026-12-22

Initial delivery: Phases 1–3 (architecture and documentation package, database,
authentication and RBAC, core administration). Later phases are listed as planned below.

### Added

#### Platform Foundation
- Architecture and documentation package: system architecture with a preview-to-production
  swap path, database ERD, API module structure, and the documentation set (SECURITY.md,
  DEPLOYMENT.md, USER_MANUAL.md, this changelog).
- Preview adaptation: Next.js route handlers replace the NestJS API, SQLite replaces
  PostgreSQL through the same Prisma schema, and in-memory rate limiting replaces Redis;
  reference Docker Compose, Nginx (TLS termination), and GitHub Actions CI configurations
  ship with the repository.

#### Database
- 12-domain Prisma schema covering approximately 45 tables: identity (users, roles,
  permissions, user_roles), organization (schools, branches, departments), students and
  guardians, employees and staff, academic structure (years, terms, grades, classes,
  subjects), attendance, finance basics, announcements, security (audit logs, login
  attempts), configuration, and portal support.
- Multi-school design from day one: `school_id` tenant scoping on every domain table,
  per-school natural keys, UUID primary keys, enforced foreign keys, indexes on frequent
  queries, soft delete columns, and database transactions for financial operations.

#### Authentication and Security
- Email + password authentication with bcryptjs hashing (cost 10).
- JWT sessions (HS256 via jose) in httpOnly SameSite=Lax cookies with 8-hour expiry.
- Account lockout after 5 failed sign-in attempts for 15 minutes, with login attempt logging
  (IP, user agent, result) and rate limiting on auth endpoints (10 requests/minute per IP in
  preview; Redis-backed in production).
- TOTP multi-factor authentication (RFC 6238) per user: server-side secret storage,
  self-service enable/disable flow, enforcement at login when enabled, admin reset for lost
  devices.
- Parent-child authorization (guardians see only linked children) and student self-scope
  (students see only their own records).

#### Authorization and Auditing
- 12 roles: Super Administrator, School Administrator, Principal, Academic Manager, Teacher,
  Student, Parent/Guardian, Accountant, Admission Officer, HR Manager, Librarian, IT Support.
- Granular permissions with `module:action` keys (for example `students:create`,
  `attendance:mark`), multi-role users with the union of permissions, and enforcement at
  middleware, API route guards, and UI visibility layers.
- Append-only audit logging of critical mutations (users, roles, students, attendance
  corrections, financial records, settings, unlocks, exports) and a filterable audit viewer
  module.

#### User Interface
- Bilingual dashboard shell: full Arabic RTL and English LTR support with instant language
  switching, dark/light mode, sidebar navigation, and permission-filtered menus.
- Reusable component library built on Tailwind CSS and shadcn/ui with loading, error, and
  empty states throughout.

#### Modules (Core Administration)
- Dashboard analytics: student and staff counts, active year, attendance statistics, recent
  announcements and activity.
- Students module: register, profiles, search and filters, restricted medical fields.
- Guardians module: guardian records and parent-child linking.
- Teachers and staff module: staff register and class/subject assignments.
- Academic setup: academic years, terms, grades, classes, and subjects with active-year
  handling.
- Attendance marking: per-class daily marking with duplicate prevention and audited
  corrections.
- Users and roles administration: accounts, role assignment, password reset, account unlock,
  MFA reset.
- Announcements: bilingual internal and public notices with publish windows.
- Finance basics: fee types, invoices with server-computed totals, payments that cannot
  exceed outstanding balances, and printable receipts.
- Reports and CSV export: filtered lists exported as UTF-8 CSV with audit-logged exports.
- Settings: school profile, locale, and timezone defaults.
- Audit log viewer: filterable read-only audit trail.

#### Portals, Public Website, and Quality
- Student portal foundation: own profile, attendance summary, announcements; parent portal
  foundation: linked children with attendance summaries and invoice status.
- Public school website: home, about, news and public announcements, and contact information
  with full AR/EN rendering.
- Seed script with bilingual demo data: one demonstration account per role
  (superadmin@faya.school, admin@faya.school, and ten more; password Faya@2026 — preview
  only); Jest unit tests for core logic; Playwright configuration for end-to-end testing.

---

## [Planned] — 0.3.0 (LMS and Assignments)

Nothing below is implemented; all items are planned for future releases.

- Courses, lessons, and course materials with S3-backed attachments.
- Assignments, student submissions, and due dates.
- Teacher portal deepening; student portal expansion (courses, lessons, homework).

## [Planned] — 0.4.0 (Examinations and Report Cards)

- Examination management: schedules, question banks, and online examinations.
- Grades and assessment records with weighted evaluation schemes.
- Bilingual report cards (PDF generation) published to parents.

## [Planned] — 0.5.0 (Finance and HR Deepening)

- Expenses, budgets, expanded financial reporting, and a payment reversal workflow.
- Payroll, salaries, and leave management (HR module).
- Library and transportation management modules.

## [Planned] — 1.0.0 (Production Hardening)

- NestJS + PostgreSQL + Redis production swap completed and load tested.
- Encryption at rest, WAF, antivirus upload scanning, session revocation, MFA recovery codes.
- WAL archiving for lower RPO; disaster-recovery runbook; penetration test and UAT sign-off.
- Notifications and communication center (email/SMS) and bilingual certificates.

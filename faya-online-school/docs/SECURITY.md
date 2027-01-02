# FAYA-Online-School — Security Guide

| | |
|---|---|
| Document | SECURITY.md |
| Project | FAYA-Online-School — Bilingual (Arabic RTL / English LTR) School Management System + LMS |
| Version | 0.1.0 — last updated 2026-12-22 (Asia/Aden) |
| Delivery status | Phases 1–3 complete: architecture and documentation package, database, authentication/RBAC, core administration. Later phases (LMS, examinations, full finance/HR) are pending and marked "Planned" where relevant. |

Related documents: `ARCHITECTURE.md` (preview-to-production swap path), `DEPLOYMENT.md`, `USER_MANUAL.md`, `CHANGELOG.md`.

---

## 1. Purpose and Scope

This document defines the security design of FAYA-Online-School, records which controls are
delivered as of version 0.1.0 (Phases 1–3), and marks what is planned for later phases and
production hardening (target 1.0.0). It implements Section 10 (Security and Compliance
Requirements) and the security rules in Section 17 of the project plan.

The platform handles sensitive data — student identities and medical notes, guardian
contacts, staff records, school financial records — so security is part of the architecture
from the beginning, not an add-on.

---

## 2. Security Principles

1. **Defense in depth** — every request passes middleware, API route guards, tenant scoping,
   and (for the UI) visibility checks. No single layer is trusted alone.
2. **Least privilege, fail closed** — users receive only the permissions their roles require;
   missing permissions, expired sessions, and invalid tenants are rejected, never allowed.
3. **Tenant isolation first** — every domain query is scoped by `school_id`; cross-school
   access is impossible for regular users.
4. **Server-side trust** — client inputs are never trusted; all validation, permission
   checks, and financial calculations happen server-side.
5. **Auditable by default** — critical mutations are recorded in an append-only audit log;
   features marked "Planned" are never claimed as active controls.

---

## 3. Authentication Design

### 3.1 Credentials and Password Storage

- Sign-in uses **email + password**. Emails are unique per user; the login form accepts the
  user's email only (no username enumeration via distinct error messages).
- Passwords are hashed with **bcryptjs at cost 10**. Plaintext passwords are never stored,
  logged, or emailed, and password fields are excluded from all API responses and audit log
  payloads.
- Password policy: minimum 8 characters, at least one letter and one digit; the seeded demo
  password `Faya@2026` must be changed before production (see USER_MANUAL.md).

### 3.2 Session Management (JWT)

- After successful authentication the server issues a **JWT signed with HS256 using the `jose`
  library**. The token carries: subject (user id), school id, role codes, and issued-at/expiry
  claims.
- The token is delivered in an **httpOnly, SameSite=Lax cookie** (8-hour expiry). In production
  the cookie is also flagged `Secure`. JavaScript cannot read the cookie, which mitigates
  token theft via XSS.
- Tokens expire after **8 hours** and sign-out clears the cookie server-side; there is no
  refresh token in 0.1.0 (silent renewal is planned for 1.0.0).
- A token revocation list is planned for 1.0.0; until then, role changes take effect at next
  sign-in, and disabling an account is enforced by the API guard re-checking account status
  on every request.
- S1 (2026-12-28, branch `safety/s1-leavers`): the same database re-check (`getFreshSession`,
  signature + account active + today's roles) now backs **every page and layout** too, so a
  closed account is refused everywhere within the same day; terminating an employee
  (PUT/DELETE `staff/[id]`) closes their account in the same transaction (active=false,
  calendar token cleared, push subscriptions deleted; an employee who is also a parent or
  student keeps the account but loses every staff role), nobody can end their own employment,
  only a super administrator ends a super administrator's, the calendar feed answers 404 for
  closed accounts, and `prisma/changes/2026-12-28-leaver-accounts.ts` closes accounts that
  were left open before the repair (dry run by default).

### 3.3 Account Lockout

- After **5 consecutive failed sign-in attempts**, the account is **locked for 15 minutes**.
- The counter resets on a successful sign-in or when the lockout window elapses.
- During lockout, attempts are rejected with a generic message plus the remaining lock time.
- School administrators and IT Support can unlock an account immediately from the Users module
  (Users and Roles — المستخدمون والأدوار); the unlock action is written to the audit log.

### 3.4 Login Attempt Logging

- Every sign-in attempt (success or failure) is recorded with: email used, IP address,
  user-agent, timestamp, and result (`success`, `invalid_credentials`, `locked`, `mfa_failed`);
  records are retained per Section 7.11 and visible to IT Support and administrators in the
  Audit Log viewer (سجل التدقيق).
- Repeated failure spikes for one IP or one account are the basis for the planned alert rule
  "failed login spike" (see DEPLOYMENT.md, Monitoring).

### 3.5 Preview Environment Note

In the preview environment, Next.js **route handlers** replace the NestJS API; the
authentication logic (hashing, JWT, cookies, lockout) is identical (swap path in
ARCHITECTURE.md). No security control is lost except Redis-backed rate limiting (Section 7.7).

---

## 4. Multi-Factor Authentication (TOTP, RFC 6238)

MFA is available **per user** and is implemented with time-based one-time passwords (TOTP)
compliant with **RFC 6238** (30-second step, 6-digit codes, SHA-1, ±1 window drift allowed).

- **Secret storage:** the TOTP secret is generated and stored server-side only, never returned
  by the API after enrollment, and excluded from CSV exports and audit payloads. Encrypting
  the secret column at rest is planned for production (Section 7.1).
- **Enable flow (user self-service from profile settings):**
  1. User requests enrollment; the server creates a pending secret and returns a one-time
     `otpauth://` URI rendered as a QR code.
  2. User scans it with any TOTP app (Google Authenticator, Authy, etc.) and submits a current
     6-digit code.
  3. The server verifies the code and flips MFA to `enabled`; it becomes mandatory at the
     next sign-in.
- **Login flow:** when MFA is enabled, a valid TOTP code is required in a second, rate-limited
  step before a session is created; failed attempts count toward lockout (Section 3.3).
- **Disable flow:** requires the account password **and** a valid TOTP code, so a stolen
  password alone cannot weaken an account.
- **Recovery:** an administrator with `users:manage` can reset a user's MFA (audit-logged,
  re-enrollment required at next sign-in); recovery codes are planned for 1.0.0.

---

## 5. Authorization (RBAC)

### 5.1 Model

Authorization is Role-Based Access Control (RBAC) with granular permissions:

- **Permission** — the atomic unit, keyed as `module:action` (for example `students:create`,
  `attendance:mark`, `invoices:record_payment`). Permissions are rows in the database, seeded
  by migration, and extensible without code changes.
- **Role** — a named collection of permissions (for example Teacher, Accountant); the Super
  Administrator role holds an implicit wildcard and is intended for platform operators, not
  daily school work.
- **User-Role assignment** — a user may hold **multiple roles**; effective permissions are the
  union of all assigned roles. This satisfies the plan requirement that a user may have more
  than one role and that permissions be configurable by the school.

### 5.2 Roles Delivered (12)

| # | Role | Purpose |
|---|------|---------|
| 1 | Super Administrator (super_admin) | Full platform management, all schools |
| 2 | School Administrator (school_admin) | School configuration and daily operations |
| 3 | Principal (principal) | Academic and administrative supervision |
| 4 | Academic Manager (academic_manager) | Curriculum, academic structure, schedules |
| 5 | Teacher (teacher) | Classes, attendance, lessons, grading |
| 6 | Student (student) | Own profile, attendance, portal |
| 7 | Parent / Guardian (parent) | Linked children, attendance, payments view |
| 8 | Accountant (accountant) | Fees, invoices, payments, financial reports |
| 9 | Admission Officer (admission_officer) | Applications and enrollment pipeline |
| 10 | HR Manager (hr_manager) | Staff records and HR administration |
| 11 | Librarian (librarian) | Library operations (schema ready; module planned) |
| 12 | IT Support (it_support) | Users, permissions, system monitoring |

Notes: the plan also lists Vice Principal and Guest — Vice Principal is modeled by assigning a
custom role subset (multi-role support), and Guest is the unauthenticated public-website
visitor (no personal data).

### 5.3 Permission Key Convention

Keys follow `module:action`:

- People and academics: `students:create|read|update|delete`, `students:medical:read`
  (Section 7.2), `academic:setup` (years, terms, grades, classes, subjects)
- Teaching and communication: `attendance:mark`, `attendance:read`, `announcements:publish`,
  `reports:export`
- Administration and finance: `guardians:manage`, `users:manage`, `roles:assign`,
  `finance:configure`, `invoices:create`, `payments:record`, `settings:write`, `audit:read`

### 5.4 Enforcement Layers

1. **Middleware** — every request to an authenticated area requires a valid session cookie;
   unauthenticated requests are redirected to sign-in. Invalid or expired tokens fail closed.
2. **API route guards** — each API endpoint declares the permission it requires (NestJS guard
   in production; equivalent check in Next.js route handlers in preview). The guard also
   re-checks account status and applies tenant scoping. A user with `students:read` but not
   `students:delete` receives HTTP 403 on delete attempts.
3. **UI visibility** — navigation items, buttons, and forms are rendered only when the user's
   permissions allow them. UI visibility is a convenience layer only; it never replaces the
   API guard.
4. **Data scoping** — even with the right permission, queries are additionally constrained by
   tenant (Section 6) and relationship scope (parent/child, student self-scope, teacher class
   assignment).

### 5.5 Sample Permission Matrix (8 key roles)

Legend: **Y** = allowed, **O** = allowed but own-scope only (own children, own records),
**-** = denied. This is a representative excerpt, not the full matrix.

| Permission | Super Admin | School Admin | Principal | Academic Mgr | Teacher | Accountant | Parent | Student |
|---|---|---|---|---|---|---|---|---|
| students:create | Y | Y | - | Y | - | - | - | - |
| students:read | Y | Y | Y | Y | Y | - | O | O |
| students:update | Y | Y | - | Y | - | - | - | - |
| students:delete | Y | Y | - | - | - | - | - | - |
| students:medical:read | Y | Y | - | - | - | - | - | - |
| academic:setup | Y | Y | Y | Y | - | - | - | - |
| attendance:mark | Y | Y | - | - | Y | - | - | - |
| attendance:read | Y | Y | Y | Y | Y | - | O | O |
| users:manage | Y | Y | - | - | - | - | - | - |
| roles:assign | Y | Y | - | - | - | - | - | - |
| announcements:publish | Y | Y | Y | Y | - | - | - | - |
| finance:configure | Y | Y | - | - | - | Y | - | - |
| invoices:create | Y | Y | - | - | - | Y | - | - |
| payments:record | Y | Y | - | - | - | Y | - | - |
| reports:export | Y | Y | Y | Y | - | Y | - | - |
| settings:write | Y | Y | - | - | - | - | - | - |
| audit:read | Y | Y | - | - | - | - | - | - |

Admission Officer, HR Manager, Librarian, and IT Support follow the same pattern in the seed
data (for example: IT Support has `users:manage` and `audit:read` but no financial or
academic permissions).

---

## 6. Tenant Isolation

The platform is multi-school from day one (per the plan recommendation).

- **school_id scoping:** every domain table (students, guardians, staff, classes, attendance,
  invoices, announcements, audit logs, and so on) carries a non-null `school_id` foreign key.
  All repository queries include a `school_id` predicate derived from the session, never from
  client input; natural keys (student code, invoice number) are unique per school.
- **API-level enforcement:** the request context resolves the caller's school from the JWT
  claim; any cross-school read or write returns HTTP 403 and is audit-logged. Super
  Administrators must explicitly select a school context to act across schools.
- **Parent-child authorization:** a guardian sees only students explicitly linked to them via
  the guardian-student relation; the link is verified server-side on every portal request.
  Even the `students:read` permission does not bypass this: parents are restricted to linked
  children (own-scope, **O** in the matrix).
- **Student self-scope:** a student can read only their own profile, attendance, and portal
  data; **teachers** can mark and read attendance only for classes assigned to them in the
  active academic year.

---

## 7. Data Protection

### 7.1 Transport and Storage Encryption

- **TLS everywhere:** Nginx terminates TLS 1.2+ (production), HSTS enabled, HTTP redirected
  to HTTPS. The public site and the app are served exclusively over HTTPS. The reference
  Nginx/TLS configuration ships with the repository (see DEPLOYMENT.md).
- **Encryption at rest (production):** the PostgreSQL volume, Redis persistence, and the S3 /
  MinIO bucket are hosted on encrypted volumes; field-level encryption for the TOTP secret
  and restricted medical columns is planned for 1.0.0.

### 7.2 Restricted Medical Fields

- S3 (2026-12-28, branch `safety/s3-health`): blood type and medical notes live behind
  their own route, `GET/PUT /api/v1/students/[id]/health`. They leave the server **only**
  for holders of `health:read` — by default exactly the HEALTH_OFFICER role ("Health
  Officer / School Nurse" / "مسؤول الصحة / الممرض المدرسي") and the Super Administrator.
  Writing needs `health:manage`.
- **Every open of a health card is audit-logged** (action READ on entity StudentHealth)
  with who, when and which student — never the content. Writes are audit-logged the same
  way.
- Health fields are excluded from the student list, GET students/[id], CSV exports and
  print pages; they left the general edit form, so saving a student's other data can never
  empty them. An admission officer may type them once at registration (write-only) and
  cannot read them back.
- A school administrator can grant the HEALTH_OFFICER role without holding the health
  permissions themselves (the only two permissions with this exception, in
  src/lib/role-rules.ts).
- `prisma/changes/2026-12-28-health-officer.ts` adds the role and the two permissions to an
  existing database (safe to run twice). Parents do not see medical fields; selective
  disclosure is planned.

- S4 (2026-12-28, branch `safety/s4-own-classes`): a staff role holding a
  permission no longer means "all students" when that role is TEACHER and the
  only one holding it — a teacher reads the students of their own classes
  (homeroom or taught subject, current or ACTIVE enrolment) plus their own
  children. Guardian rows are returned only for guardians:read (a finance
  viewer gets the main guardian's name and phone; others none); invoices only
  for finance:read staff and the family; the librarian gets name, number,
  class and photo (the full field allowlist is studentFieldAccess since S6,
  which also the admin student page follows). Student documents are readable only by documents:manage
  holders, the principal and the family (src/lib/documents-access.ts). The
  Roles screen shows the effective matrix from src/lib/rbac.ts, read-only;
  PUT roles/[id] answers 409 — the server enforces the code, never database
  permission rows.

- S6 (2026-12-29, branch `safety/s6-corrections`): the last places that skipped
  the access rules were closed, and the field rules became ONE function.
  `studentFieldAccess` (new src/lib/student-fields.ts) is the allowlist both
  GET students/[id] and the admin student page follow, so the page and the API
  cannot drift apart: a viewer outside studentAccess loads nothing
  (ForbiddenScreen), the guardians/fees/documents cards render only for
  viewers who get that data, and the block reason reaches the browser only for
  guardians:manage. GET students/[id] grants fields by name — the librarian
  gets id, number, names, class, photo; the health officer adds birth date and
  gender; the accountant adds the main guardian's name and phone and the
  invoices; address, nationality, previous school, notes and the leaving fields
  stay with students:update holders, the principal and the academic manager;
  a teacher keeps birth date, gender and guardians for the own classes; the
  family keeps what it had minus notes and the leaving fields. A PARENT role
  on a staff account no longer opens the school: invoices, guardian contacts
  and the students-list phone ride on the STAFF roles (staffHasPermission)
  plus the person's own children (ownStudentIds). A blocked guardian now hears
  nothing about the child on the last three surfaces — the meetings list, the
  meeting notices and the permission-request notice — and all nine
  notification sites in src were swept once more: the absence decision, the
  discipline notice and the homework grading already filtered blocked links;
  the appointments POST cannot attach a blocked child; messages stay a staff
  surface over the filtered contacts; invitations are about the login link;
  notify.ts applies whatever list its caller passes (the S2 rules live there).
  The dashboard's early-warning panel and POST students/[id]/discipline use
  the same scoping as their API twins, so a teacher sees and writes only
  inside their own classes. PUT staff/[id] closes the account only when the
  status CHANGES to TERMINATED — a re-save never closes an account an
  administrator reopened (prisma/changes/2026-12-28-leaver-accounts.ts heals
  the pre-repair leavers; verified again: lists 1 → commit closes 1 → rerun
  lists 0). The 307 that bounces portal-only roles from /admin now carries a
  body without data outside the viewer's access — verified live per role: an
  administrator gets the full page, a librarian only the base fields, a
  teacher only what S4 allows for an own-class pupil, a parent on a foreign
  child nothing at all.

- Review of M1 to M5 (2027-01-01, branch `fix/m-review`): a guardian with
  `accessBlocked` gets no message when a credit note, an office payment or another
  request settles an invoice. Families get only APPROVED credit notes, whatever
  filter they send, and never the reason, the names of staff or the reason of a
  plan. A closing names every channel that holds money and was not counted
  (without its sum) and is refused; whoever counted LAST cannot confirm, and a
  closing that was sent back cannot be confirmed before a new count.

- Review of T1 to T5 (2027-01-02, branch `fix/t-review`). What was not so before:
  - A blocked guardian is compared with the handover check's own function
    (src/lib/pickup-block.ts), so +967, another spelling, a title or a shorter name no
    longer gets through, and only the blocked guardians of THIS child count.
  - An import never links an existing guardian by itself, in the guardians kind neither.
    Staff can only choose a person whom the screen offered for that phone.
  - The guardians' permission is asked for by the columns found, not by an English title.
  - Going over a class's capacity needs classes:manage in every route (src/lib/seat-answer.ts)
    and is logged with the numbers: new student, edit, back to active, enrolment, promotion.
  - Counting seats and approving an application happen in one Serializable transaction.
  - A take-back compares every column of a record, not two words of its name, and refuses
    to run when the tables of the schema cannot be read.

- U5 (2027-01-02, branch `feat/u5-roles`): the three new roles follow the same
  permission discipline as every other role, and who may grant which role is a table
  (nobody grants their own roles; WELFARE_OFFICER stays with the SUPER_ADMIN; a role
  unknown to the code or the database answers 422 with its name and saves nothing —
  the old code saved a person without any role). The vice principal and the
  counselor are in the protected accounts family: only a SUPER_ADMIN or a
  SCHOOL_ADMIN may set their passwords or reset their two-step sign-in.

- U4 (2027-01-02, branch `feat/u4-areas`): hidden areas are closed on the SERVER —
  the guard answers 404 AREA_OFF before any data is touched, for SUPER_ADMIN too,
  and the three device-facing transport routes (track, sign, manifest) check the
  area inline. What stays open when a neighbour hides (the wallets, the pickup
  people, the staff pages) is named in the areas file, so an exemption is a
  decision, not an oversight.

- U3 (2027-01-02, branch `feat/u3-providers`): the real providers. Keys live in the
  environment only and are never saved, printed or answered — a provider can be
  chosen only when its variables exist, and the refusal names what is missing. Both
  result routes check the signature over the RAW body with timingSafeEqual before
  anything is parsed and store no names, numbers or message texts — only codes and
  statuses. WhatsApp carries no free text (an approved template with a fixed value
  order; no class, no amounts, no absence reasons, no health), and the child is
  named as short as it is safe. A parent answering STOP ends the WhatsApp consent
  for every guardian with that phone, matched the way the blocked-guardian check
  matches phones.

- U2 (2027-01-02, branch `feat/u2-outbox`): the outbox. Error texts on delivery rows
  carry CODES ONLY — never the message, the name, the phone number or the address
  (a provider echo of the payload is never stored). The history shows the recipient
  masked: a phone's last three digits, an e-mail's first letter and its domain, and
  the full number never leaves the server (a test asserts it). The pre-send gate
  re-checks the WhatsApp consent, blocked guardians, closed accounts and paid
  invoices just before sending, with the same functions the rest of the app uses.
  The claim is a guarded updateMany — two servers cannot send one row twice, and
  the dedupe key makes a double press write nothing.

- U1 (2027-01-02, branch `feat/u1-sign-in`): two-step sign-in and sessions that end.
  Wrong codes lock the ACCOUNT — 5 tries, 15 minutes — no matter which address the
  request claims (the old code trusted X-Forwarded-For), a right password does not
  reset the counter, and a code is good for exactly one sign-in (the last used
  30-second step is claimed with a guarded update). Recovery codes are stored only as
  bcrypt hashes and each works once. The school can require two-step sign-in for
  staff roles; the gate lives in the session check and the API guard, not in single
  routes. Setting another person's password, resetting their two-step sign-in or
  switching their account follows one rule that an IT-support account cannot get
  round for the admin family. mfaSecret and the recovery hashes appear in no answer —
  a test that finds every user-returning route itself checks that. Passwords set by
  staff follow the same strength rule as self-chosen ones and are never in the
  notification.

- T5 (2027-01-02, branch `feat/t5-undo`): taking an import back. The take-back runs in
  one Serializable transaction that rebuilds the plan and agrees with the preview the
  user confirmed — a record used or changed in between answers 409 CHANGED and nothing
  is deleted. A row can go only when nothing outside the same import points at it and
  its name-hash still matches (a corrected name stays); a guardian a staying child
  still uses stays with it; children who were in the school before the import are never
  candidates. The preview and the log carry reasons and numbers only — never names or
  file content. The reason of a take-back is stored on the import, and the same
  permission as the kind's import is checked again on every press.

- T4 (2027-01-02, branch `feat/t4-people`): people import. A blocked guardian cannot
  come back through an import: a row bringing the same phone or the same folded name as
  a blocked guardian of that child is refused, and no choice on the screen lifts it
  (compared like the handover check). Existing guardians are never linked by themselves —
  the screen shows who they are and staff decide per row; undecided rows are not
  imported. An import never makes a login. No blood type, no medical notes, no custody
  and no salary can be imported (unknown columns are named and dropped). The first
  guardian becomes main and emergency — a child never gets a second main.

- T3 (2027-01-02, branch `feat/t3-import`): the import screen. The content of an
  imported file is never stored and never logged — not the file, not its name, not a
  row; the audit log and the ImportJob carry only the kind, the counts and the import
  number. No blood type, no medical notes, no custody, no salary and no password can be
  imported (unknown/forbidden columns are named as "not imported"). An import never
  makes a login, never sends a message or a webhook. Each kind checks its own
  permission with staffHasPermission; a family holds none of the five and the privacy
  sweep proves the new route answers them a refusal. The commit re-checks the counts
  inside a Serializable transaction — what the screen sent about counts is never the
  truth.

- T2 (2027-01-02, branch `feat/t2-seats`): seats. The seat check lives in ONE function
  and every writer goes through it, so no route can quietly overfill a class. The
  over-capacity choice is gated by classes:manage (checked with staffHasPermission,
  never session.perms), taken only after a deliberate screen confirmation, and logged
  with the numbers. The seat math is always re-read from the database inside a
  Serializable transaction — what the browser sends about counts or free seats is
  never the truth.

- T1 (2027-01-02, branch `feat/t1-names`): names and search. One function
  (src/lib/name-search.ts) writes every name column on the five people models —
  a test reads the route and seed sources and fails on any write that skips it, so
  searchName can never silently miss a row. The folded search never widens a
  viewer's scope: it only adds words to the same permission-checked where-clause.
  Numbers are the highest existing + 1 through nextReference retries, so a
  hand-made number can no longer wedge creation with a permanent 409.

- M5 (2027-01-01, branch `feat/m5-closing`): the daily closing. finance:manage closes
  the day, and confirming (or sending it back) needs finance:approve from ANOTHER
  person — the closer is refused whatever their role is, and the accountant holds no
  finance:approve. The claim of the day's money happens in ONE Serializable
  transaction with a conditional claim (closingId still null in the where), so no
  payment is counted twice and none is skipped, even when somebody pays at the same
  second. The counted numbers come from the screen, the expected sums and the
  differences are worked out by the server; a difference is refused without a reason.
  A confirmed closing never changes; a sent-back closing keeps the same payments and
  its old counts go to the log as amounts. The whole surface is finance-staff only —
  families and teachers never see any of it, and the CSV export needs finance:export.

- M4 (2027-01-01, branch `feat/m4-instalments`): instalments. Only staff with
  finance:manage split an invoice or a whole fee generation, and a plan can be
  replaced only while the invoice is open — the reason is required and the
  replacement is logged (the reason's words never enter the log). The parts always
  sum to exactly the invoice's total, so splitting never changes what the family
  owes. What is paid of a part is worked out from the invoice's numbers by one
  function — never stored — so a part's numbers can never disagree with the
  invoice's. The family's pages expose only the plan and the worked-out amounts;
  reminders target instalment parts and never reach a blocked guardian.

- M3 (2027-01-01, branch `feat/m3-credit-notes`): credit notes and the rule for what
  is owed. One file (src/lib/invoice-money.ts) decides what an invoice owes — every
  screen and API reads the same number, so two surfaces can never disagree about
  money. Nobody moves money alone: finance:manage asks for a credit note, somebody
  else with finance:approve decides (the asker is refused whatever their role is,
  the accountant holds no finance:approve); at the decision the invoice is read
  again in the same transaction and all APPROVED credit notes never pass the
  invoice's total; the credited amount moves with the invoice's old values in the
  where, so a concurrent payment or refund loses cleanly. An invoice that becomes
  CANCELLED or PAID closes its family's waiting payment requests in the same
  transaction — a family can never pay a cancelled invoice through a stale request.
  Marking a refund as paid records who paid it out, when, the channel and the
  reference (the reference never reaches a log or an error message), and the amount
  joins invoice.refunded so the family owes it again unless a credit note took it
  off. Old paid refunds keep refunded = 0 (no backfill), so nobody suddenly owes
  money from before the change. Families see only APPROVED credit notes — never one
  that waits or was refused.

- M2 (2027-01-01, branch `feat/m2-wallets`): payment by wallet. The school's wallet list
  lives in the Setting row `finance.wallets` (JSON, stable id per wallet, ships empty —
  no brand names in the code) and is edited beside the bank details with finance:manage.
  A wallet payment resolves the wallet SERVER-side from that list — unknown or inactive
  wallets answer 422 — and stores the wallet's NAME as it was on that day on both the
  payment request and, at confirmation, the payment. A reference is now required for
  WALLET and BANK_TRANSFER, staff included. The same reference twice (compared without
  spaces and in one letter case, within the same method and wallet) answers 409
  DUPLICATE_REFERENCE with the earlier receipt number; staff may book it again with
  `sameTransfer: true` and that choice is logged (the log carries the receipt number,
  never the reference text). A family's request is accepted without a word and finance
  sees a duplicate warning beside it before confirming.

- M1 (2027-01-01, branch `fix/m1-billing-year`): nobody is billed twice. Every invoice
  remembers the school year it bills (`Invoice.academicYearId`; fee generation writes it,
  a hand-written invoice may carry it and the server checks that the year exists). The
  already-billed read inside fee generation's Serializable transaction counts an invoice
  of THIS year only — by its year id, or by its issue date when it has none — so two
  presses before the year starts or after it ends bill each student once, and next
  year's early invoices never cover this year's fee types. The hand-written invoice
  number is counted inside the transaction and rerouted through nextReference, so two
  clerks pressing save at the same moment get distinct numbers instead of a crash.
  Amounts with more than two decimals are refused (422). `prisma/changes/list-double-billed.ts`
  lets a school list the old damage (invoice numbers and amounts only, never names,
  read-only).

- S5 (2026-12-29, branch `safety/s5-money`): nobody moves money alone. A new
  `finance:approve` permission (SCHOOL_ADMIN and SUPER_ADMIN, never the
  accountant) gates every refund approval/rejection and every discounted
  invoice decision, and the person who asked for the refund or made the
  invoice cannot decide their own question — whatever their role is, super
  administrator included. The refund limit (approved + paid refunds of a
  payment never pass its amount) is re-checked at the approval inside the
  same transaction with a payment-row lock, and only one decision lands on a
  pending refund (conditional update). A discounted invoice is saved as DRAFT
  with a required reason and needs a second person to become ISSUED; who and
  when is stored on the invoice, never the reason's wording in the audit log —
  the audit line says that the invoice was decided, not what the discount was
  for. Payment recording and payment-request confirmation re-read the balance
  and the state inside the transaction and move them only if they are still
  the same, so no double click and no second person can book money twice, and
  the total paid never passes the invoice. A DRAFT invoice takes no payment
  and no payment request and reaches no family.

- S2 (2026-12-28, branch `safety/s2-blocked-guardian`): the school can block a
  guardian from one child (the S6 corrections closed the last three surfaces:
  the meetings list, the meeting notices and the permission-request notices) (`StudentGuardian.accessBlocked`; the gate is
  `getParentChildren` in src/lib/portal.ts and every direct guardian query).
  A blocked guardian receives nothing about that child — records, results,
  fees, documents, receipts, print pages, live classes, calendar entries,
  meetings, permission requests, messages with the child's teachers — and no
  notice, email, WhatsApp, SMS or push about the child, including hand-sent
  mail to all parents when the blocked child is their only one. Custody
  (SOLE/JOINT/NONE) stays informational and never blocks. The block reason is
  stored on the link only for guardians:manage and is NEVER written to the
  audit log, which records only that access changed. Blocking needs a reason;
  a family never learns about a court order from a screen.

### 7.3 Soft Delete

- Domain records use soft deletion (`deleted_at` timestamp) rather than destructive deletes.
- Soft-deleted records are excluded from default queries, remain recoverable by
  administrators, and preserve historical academic and financial integrity.
- Hard delete is reserved for platform maintenance scripts and requires explicit confirmation
  plus audit logging.

### 7.4 Audit Logging of Critical Mutations

- `audit_logs` is append-only. Recorded: actor (user id), school id, action
  (`created`/`updated`/`deleted`/`login`/`unlock`/`export`), entity type and id, before/after
  field diff for sensitive entities, IP address, and timestamp.
- Critical mutations always audited: user and role changes, permission assignments, student
  and guardian record changes, attendance corrections, invoice and payment mutations, settings
  changes, deletions, MFA enable/disable, account unlock.
- The Audit Log module (filter by user, action, entity, date range) is read-only for all
  roles.

### 7.5 Financial Transaction Validation

- **Invoice totals** are recomputed server-side from line items on every create/update; client
  totals are ignored. Invoices cannot be saved with mismatched totals.
- **Payments cannot exceed the outstanding balance** of the invoice; overpayment attempts are
  rejected with a validation error.
- Invoice, payment, and receipt operations run inside **database transactions** (Prisma
  interactive transactions), ensuring balance consistency.
- Financial records are immutable once posted; corrections use compensating entries
  (reversal workflow planned for 0.4.0), and every financial mutation is audit-logged
  (Section 7.4).

### 7.6 Secure File Uploads

- **Whitelist by type and size:** documents (pdf, docx, xlsx) up to 10 MB; images (jpg, png,
  webp) up to 5 MB. MIME type and magic bytes are validated server-side; executables and
  scripts are rejected.
- **S3 presigned uploads:** the API issues short-lived presigned PUT URLs; the browser uploads
  directly to S3-compatible storage (MinIO in self-hosted production). The API never proxies
  large file bodies.
- **Object keys** are random UUIDs; the original filename is stored as metadata only. Objects
  are served through short-lived presigned GET URLs, never as executable paths, and the
  bucket is not publicly listable.
- **Antivirus:** a ClamAV scan hook is required before production go-live (planned item);
  until then uploads are limited to staff roles, student uploads are disabled, and upload
  events are audit-logged.

### 7.7 Rate Limiting

- **Preview environment:** auth endpoints (sign-in, MFA verify) are limited to **10 requests
  per minute per IP** with an in-memory limiter; HTTP 429 responses include `Retry-After`.
- **Production:** the same limits are enforced with a **Redis-backed sliding window** so the
  limit holds across all API instances. General API endpoints have a higher default budget
  (planned tuning during load testing).
- Rate limiting is in addition to account lockout (Section 3.3).

### 7.8 CSRF, XSS, and Injection Defenses

- **CSRF:** the session cookie is SameSite=Lax (blocks cross-site POSTs); state-changing
  requests additionally verify same-origin; there are no state-changing GET endpoints.
- **XSS:** all rendering goes through React/JSX escaping; no `dangerouslySetInnerHTML` on
  user content; a strict Content-Security-Policy header is part of the reference Nginx config
  and is tuned per environment.
- **SQL injection:** all database access goes through Prisma parameterized queries; raw SQL is
  prohibited except in reviewed migration scripts.
- **Validation:** every request body is validated server-side before touching the database.

### 7.9 Secrets Management

- Secrets live in `.env` files that are **gitignored and never committed**; the repository
  contains only `.env.example` with placeholders, and CI injects secrets from the platform
  secret store. Required secrets include `AUTH_SECRET`, database, S3, and SMTP credentials
  (full table in DEPLOYMENT.md).
- `AUTH_SECRET` must be generated with `openssl rand -base64 48`. **Rotation:** rotating
  `AUTH_SECRET` invalidates all sessions immediately (users sign in again); schedule rotation
  during low-usage hours. Database and S3 credentials rotate per the operations calendar;
  rotation events are logged. Secrets are never exposed to frontend code and never logged.

### 7.10 Automated Backups and Restore Testing

- Nightly **pg_dump** of PostgreSQL plus nightly sync of the object-storage bucket, with
  **30-day retention** and off-site copy. Schedule, commands, and monitoring are specified in
  DEPLOYMENT.md.
- A **monthly restore drill** (restore into an isolated database, integrity checks, measured
  recovery time) is mandatory before go-live; a backup that has not been restored is not
  considered a backup.
- Backups contain personal data; they are encrypted at rest and access-restricted to
  operators.

### 7.11 Data Retention and Privacy

- Login attempts and audit logs are retained 12 months online, then archived; soft-deleted
  records follow school policy (default 24 months) before audit-logged purge scripts run.
- Student personal data is collected on a need-to-know basis; the platform supports export of
  a student's record for data-portability requests and supports deletion workflows subject to
  academic and financial record-keeping obligations.
- The public website collects no personal data beyond admission inquiry forms submitted
  voluntarily.

---

## 8. Security Checklist (as of 0.1.0, Phases 1–3)

| # | Item | Status |
|---|------|--------|
| 1 | Password hashing bcryptjs cost 10 | Delivered |
| 2 | JWT (HS256, jose) in httpOnly SameSite=Lax cookie, 8h expiry | Delivered |
| 3 | Account lockout: 5 failures / 15 minutes | Delivered |
| 4 | Login attempt logging | Delivered |
| 5 | TOTP MFA (RFC 6238), per-user enable/disable, enforced at login | Delivered |
| 6 | RBAC: 17 roles, granular `module:action` permissions, multi-role users | Delivered |
| 7 | Permission enforcement: middleware + API guards + UI visibility | Delivered |
| 8 | Tenant isolation via `school_id` scoping | Delivered |
| 9 | Parent-child authorization and student self-scope | Delivered |
| 10 | Audit logging of critical mutations + audit viewer module | Delivered |
| 11 | Financial validation: server-side totals, payments capped at outstanding | Delivered |
| 12 | Soft delete on domain tables | Delivered |
| 13 | Restricted medical fields (server-side filtering) | Delivered |
| 14 | File upload whitelist (type/size) + presigned S3 uploads | Delivered |
| 15 | Rate limiting: auth endpoints 10/min per IP (preview, in-memory) | Delivered (preview) |
| 16 | Redis-backed distributed rate limiting | Planned (production swap) |
| 17 | HTTPS/TLS termination config (Nginx) | Reference config provided; enforced at production deploy |
| 18 | Encryption at rest (DB volume, bucket, field-level) | Planned (production infrastructure) |
| 19 | Antivirus scanning of uploads (ClamAV hook) | Planned (required before go-live) |
| 20 | WAF in front of Nginx | Planned |
| 21 | Session revocation list, silent renewal, MFA recovery codes | Planned (1.0.0) |
| 22 | Automated backup jobs | Reference scripts provided; scheduling at production deploy |
| 23 | Monthly restore drills | Planned (mandatory before go-live) |
| 24 | Penetration test / vulnerability assessment | Planned (Phase 9 — testing and security) |
| 25 | Strict CSP tuning and security headers audit | Partial (baseline provided); tuning planned |
| 26 | Data retention purge jobs | Planned |

---

## 9. Incident Response (Brief)

A full runbook is planned for 1.0.0. Interim guidance:

1. Contain: disable the affected account (Users module) or block the IP at Nginx.
2. Preserve: export the relevant audit log and login attempt records before changes.
3. Rotate and restore: if credentials may be compromised, rotate `AUTH_SECRET` and affected
   credentials (sessions invalidated); if integrity is in doubt, restore the latest backup.
4. Report: record the timeline and remediation in the operations log; notify the school
   administration per contract.

---

## 10. Phase 9 Security Assessment (2026-12-23)

Scope: full codebase audit + live probing of the running preview build. Method:
(1) static scans — route hygiene scan (`scripts/p9-contract-static.js`: auth, input
validation, error handling, rate-limit contract on all 136 routes), session/cookie
review, upload handling review, tenant-isolation scan (schoolId/user scoping);
(2) runtime probes — permission matrix across all 12 seeded roles × 14 endpoints
(`scripts/faya-perm-matrix.js`), envelope/contract suite (`scripts/p9-contract.js`,
57 checks), 5 critical-workflow integration flows (`scripts/p9-integration.js`,
53 checks), concurrency load (`scripts/faya-loadtest.mjs`).

### 10.1 Findings and remediation (all fixed in this phase)

| # | Severity | Finding | Remediation |
| --- | --- | --- | --- |
| F-1 | High | `GET /api/v1/students` returned the whole school roster to any session holding `students:read` — PARENT sessions could enumerate all students including guardian phone numbers (IDOR) | Route now scopes parent sessions to their own children via the `StudentGuardian`→`Guardian.userId` link; enforced by runtime check in the permission matrix (parent=5 rows vs admin=40) |
| F-2 | Medium | No security response headers (CSP, frame, sniffing, referrer) | Baseline headers added for every route in `next.config.ts`: CSP (self-restricting, Next-compatible), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/mic/geo off), HSTS |
| F-3 | Medium | `POST /api/v1/auth/mfa` (TOTP verification) and `POST /api/v1/attendance/checkin` (QR self check-in) had no rate limiting — brute-forceable | `rateLimit()` added: mfa 10/min/IP, checkin 30/min/IP; static scan contract now 4/4 |
| F-4 | Low | Two mutating routes authenticated via raw `getSession()` instead of `guard()` | Verified both are intentional (logout cookie-clear; notifications read-all for own session); documented in the route-hygiene exemption list |
| F-5 | High | `/admin/*` layout gated authentication only — teacher/student/parent sessions could browse the entire admin UI shell (APIs still enforced permissions, so data stayed protected) | `src/app/admin/layout.tsx` now bounces portal-only roles (STUDENT/PARENT/TEACHER) to `/portal`; verified live (teacher → 307 /portal, admin → 200) and locked by an e2e regression test |

### 10.2 Controls verified working (no change needed)

- **Sessions**: HS256 JWT in httpOnly/SameSite=Lax cookie, `secure` in production,
  8 h TTL, tamper rejection verified by unit test (`tests/session.test.ts`).
- **Account lockout**: 5 failed logins → 15 min lock; login rate limit 10/min/IP
  (observed live during testing — the matrix tool itself was throttled).
- **MFA**: TOTP (RFC 6238) for privileged roles, 5-minute staging token, now rate-limited.
- **RBAC**: 17 roles, permission keys checked per route via `guard(req, perm)`; the
  live matrix confirmed deny-by-default for cross-domain access (e.g. teacher↔HR,
  accountant↔grades, admission↔finance) and by-design exceptions (PRINCIPAL
  `hr:read`, SCHOOL_ADMIN `hr:*`) matching `src/lib/rbac.ts`.
- **Input validation**: 110/110 mutating routes zod-parse their bodies; list params
  clamped (pageSize ≤ 100); upload endpoints enforce 10 MB cap + MIME allowlist +
  ownership checks.
- **SQL injection**: all data access via Prisma parameterized queries; no raw
  string interpolation found.
- **Tenant isolation**: 42 files scope by `schoolId`; portal endpoints scope by
  userId/student/employee; platform-level tables (users, roles, reports) are
  permission-gated. Single-school deployment assumption documented for those tables.
- **Audit trail**: sensitive mutations write `AuditLog` entries with actor + IP.
- **QR/document codes**: HMAC-signed with AUTH_SECRET, Crockford base32, tamper
  rejection verified by unit tests (`tests/verify-docs.test.ts`).

### 10.3 Residual recommendations (pre-production)

1. Replace the baseline CSP with nonce-based `script-src` once on a stable build.
2. Add `middleware.ts` for centralized auth redirects (currently per-page checks).
3. Add `schoolId` scoping to users/roles/reports queries when multi-tenant
   deployment begins (schema already carries School + schoolId everywhere).
4. Rotate `AUTH_SECRET` and all demo credentials before go-live; store in a
   managed secret store (see §7.1).
5. Move upload storage from local disk to the S3-compatible object storage
   provisioned for production.

---

## 10.1 K1 — Concern Reporting (plan v3, 2026-12-31)

Reported-concern text is handled as sensitive data end to end: it lives only
in the ConcernReport row (and its append-only notes) and never reaches the
audit log, notifications, exports, webhooks or error messages. Reading is an
identity check on the two people the school named (School.welfareOfficerUserId /
welfareBackupUserId) evaluated server-side in one function
(src/lib/concern-access.ts) used by every route and page — role permissions
(including SUPER_ADMIN's "*") never grant it, and a replaced officer loses
access at the next request. A report about a named person is excluded from
their own inbox even as a count. Children's reports are invisible to parents
and teachers; the reporting person sees only number, date and state, because
devices may be shared. The form is rate-limited to 10 reports/hour/person and
the refusal carries the school's work phone instead of an error trail.

That a report exists is as sensitive as its text. Log rows about reports
(entities ConcernReport and ConcernNote) hold only the person and the report's
id, stay in the database, and are left out of every screen that lists the log:
the start page of the staff area and /admin/audit. Every query that lists the
log uses `GENERAL_LOG` from src/lib/audit.ts, and a test checks that. The
opened report names the child and the person who reported it, for the reader of
that one report only; the inbox list has no names. The form tells the person
that their name goes along.

---

## 10.2 K2 — Consents (plan v3, 2026-12-31)

Consent answers are append-only rows that are never edited or deleted; the
newest row per guardian and kind counts, and only for the CURRENT text
version — changing the text restarts the asking. The effective decision is
computed in one place (src/lib/consents.ts): not answered counts as NO, only
unblocked guardians count for a child, differing guardians produce a NO, and
a guardian blocked from any child loses the voice entirely. Paper answers
are entered only by guardians:manage and are marked as paper with the
entering staff member. The WhatsApp gate (gateWhatsappRecipients) is the one
checkpoint every WhatsApp sender shares — a guardian who did not say yes is
never contacted on that channel — and the broadcast preview reports the
exclusions. The student's state is visible only to staff who may read base
student data; the family's own page shows only their own children.

---

## 10.3 K3 — Message Review (plan v3, 2026-12-31)

Message review is an audited, reason-gated capability held exactly by the
accounts carrying the SCHOOL_ADMIN or PRINCIPAL role — the check is on the
role keys (src/lib/message-review.ts), so a SUPER_ADMIN account without one
of those roles never gains it through "*". A look requires a reason of at
least ten characters, is itself stored (who, whose, period, reason, when),
and is listed to both roles without any way to change or delete it. The
review surface is strictly read-only: no edit, no delete, no answering in
somebody else's name, and looking never marks a message as read. The
reviewed message text is treated like concern text: the audit log records
that a look happened (never the words), and POST messages no longer writes
the subject into the audit log.

---

## 10.4 K4 — Absence Messages (plan v3, 2026-12-31)

The absence queue rides inside the attendance transaction with a database
unique key — a save can never duplicate a message and never fails or waits
on the sending, which happens after the commit and marks each row sent,
failed or not connected. Guardians are selected only through the unblocked
links (a blocked guardian hears nothing), the WhatsApp channel asks the K2
gate (consent) on top of the school's switch and a connected provider, and
the message template carries the child's name, the school day, the school's
phone and an answer-in-the-app line — never grades, reasons or discipline.
The child's notices die with the child's record (ON DELETE SET NULL) and the
per-day counts shown to the teacher carry no phone numbers.

## 10.5 L1 — Report and consent privacy fixes (2026-12-31)

The welfare-officer identity rule now wins over the principal override: an
officer or backup who is also the principal can never read a concern report
filed about themselves (the same rule sits in the inbox query and in the
notification routing). Concern reference numbers are random six-digit
numbers, so they leak no counts. Consent answers are visible through one
scope function — administrators and guardians:manage read all, teachers
their own pupils, families their unblocked children, students their own
state without guardian names or ids, every other staff role refused (403).
Paper entry for the guardian kinds (WHATSAPP, NEWS_OFFERS) requires the
guardian's row id, so accountless guardians work and the WhatsApp gate
finds their answers.

## 10.6 L2 — Message review and absence-queue fixes (2026-12-31)

The review answer never shows the reviewer their own messages (excluded and
counted in the answer), and the person search is reviewer-gated as before
while now listing closed accounts marked closed — names only, no emails or
phones, matching case-insensitively in English and Arabic. The absence
write path can no longer lose attendance on PostgreSQL: the notices that
already exist are read inside the transaction and only the missing ones are
inserted with a parameterized ON CONFLICT DO NOTHING statement, so no
unique-key error is ever caught inside the transaction. A save answers
`{ noticesPending: true }` before any sending; each row is claimed
PENDING→SENDING with a guarded update (two senders never send one message
twice) and "Try again" takes back claims older than ten minutes. A teacher
sees and re-sends only their own classes' notice counts (ACTIVE enrollment
in their classes, the same rule the roster uses), the dateless counts answer
uses School.timezone, and a same-day correction is a full bilingual sentence
("arrived late" / "تم تسجيل وصول … متأخرًا اليوم") — names go to the
guardian's own notification, never into logs.

---

## 10.5 K5 — Bus and Handover Records (plan v3 part B, 2026-12-31)

Device keys are stored only as SHA-256 hashes; the GPS key and the driver
tablet key are separate (the GPS key posts positions only), both switchable
off by clearing, and the driver key expires. Handover records are accepted
only from the child's pickup list — an unblocked guardian or a school-added
person — with blocked guardians refused by a fixed text that never carries
the reason; phone-authorized handovers are marked with the allowing staff
member and announced to the school. Records are unique per child+trip+
direction with a 24-hour capture window. Positions are audited per connect
and per refusal, not per ping, and pruned after the school's retention
window. The family live answer hides inactive buses, counts only ACTIVE
children, and withholds coordinates outside trip windows.

## 10.6 K6 — AI Helper Gates (plan v3 part B, 2026-12-31)

A danger-sign detector runs on the student's text server-side before any
provider call; a match returns a fixed kind answer (never the text, never a
notification) and the audit carries only the sign category. The child's
name never reaches the provider. The helper requires the school's
written-agreement switch AND the per-child K2 AI_HELPER consent; the hidden
z-ai provider paths are removed so only the school-set gateway exists.
Daily per-student and per-school limits and a recording-size check run
before the provider; the transcription request carries the real recorded
type and the coach's Arabic language hint. The student portal is the only
surface whose CSP allows microphone=(self) and blob: media.

## 10.7 L3 — AI helper voice and history fixes (2026-12-31)

One gate — assistantGate — now runs in all three assistant routes (text
chat, voice, pronunciation) BEFORE anything is sent: no recording reaches
the speech company and no question reaches the model while the school
switch, the child's AI_HELPER consent or the daily limit says no (a local
HTTP speech stand-in that counts requests receives ZERO during refusals).
The daily limit finally works — it keys the STUDENT id, counts
pronunciation attempts, and measures the day in School.timezone — and the
refusal codes are distinct so the student sees the specific reason in
their own language (school off / consent missing / daily limit). A
dangerous turn never rides to the provider in the history: the server
strips every dangerous user turn and the answers after it, and the
student's own screen strips the same history before sending. The detector
compares NORMALIZED text (vowel marks, tatweel, alef forms, ى/ي, ة/ه,
repeated letters, curly quotes, apostrophe-less English) with photo-request
keywords scoped to the child's body or self, so homework photo requests
stay quiet. The recorded mime type travels with every transcription, and
the Permissions-Policy override (microphone on the portal only) is verified
on the built server for /portal, /portal/*, /admin, /login and /driver.

## 10.8 L4 — Bus, handover and driver-screen fixes (2026-12-31)

The driver screen builds its handover body through one exported function
and posts it with the server's field name (driverKey) — the screen once
sent deviceKey and every save answered 422 — and the dialog shows the
child's pickup list from the server's manifest with nobody preselected,
with "Somebody else — the school allowed it by phone" below it. The
allowing staff member is CHOSEN FROM A LIST the server provides and is
re-checked server-side (an open account holding the authorizing roles);
the record carries the account's name and id and the staff member is told.
A typed name matching a BLOCKED guardian (normalized compare across letter
cases and Arabic forms) is refused with the fixed driver text while the
school is notified, and a blocked guardian's name or phone cannot come
back through the pickup-people form. Queued offline records keep the
RECORD time and their body, permanent refusals (409/403/422) leave the
queue with the reason shown, and two handovers at the same moment answer
one 201 and one 409 — never a 500. Trip times are real data now (four
HH:MM windows validated together — format, both-or-none, end after start,
no overlap), with a warning on the transport page for routes without
times. The GPS ping log lost its per-position lines (five positions were
five log lines) and caps the connect and refused lines per address per
minute, with no part of any key in a log. GET transport/signatures scopes
by the staff rule GET /live has, so a principal who is also a parent sees
the school view. The FUT-era change files are replaced by ONE pair
(2026-12-31-bus) generated by prisma migrate diff — verified on a database
with rows: applied, then the diff against the current schema is EMPTY.

Review of L1 to L4 (2027-01-01). The rule for blocked guardians lives in ONE
place (src/lib/pickup-block.ts) and is checked again in the pickup list, the
driver's manifest and every handover, by name and by phone number, so that a
pickup person added before the block is no way back. The name on a handover
record comes from the server's list. Who may allow a handover by phone is read
from the role table (PRINCIPAL or guardians:manage). The school is told about
every refused attempt. The danger detector catches every sentence of the
review; it stays a word list and can miss things.

---

## 11. Document Control

- Owner: FAYA-Online-School engineering; reviewed at each release and before production go-live. Changes are tracked via repository history and CHANGELOG.md.

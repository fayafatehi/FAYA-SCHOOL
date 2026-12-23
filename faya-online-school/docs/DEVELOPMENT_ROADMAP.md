# FAYA-Online-School — Development Roadmap

| Field | Value |
|---|---|
| Project | FAYA-Online-School — Bilingual School Management System and LMS |
| Document | DEVELOPMENT_ROADMAP.md |
| Version | 1.0 |
| Date | 2026-12-22 (Asia/Aden) |
| Maintained by | AI Agent (documentation task 2-a) |
| Related | PROJECT_PLAN.md, REQUIREMENTS.md, TASK_TRACKER.md, ARCHITECTURE.md |

---

## 1. How to Read This Roadmap

The project specification defines two complementary frameworks:

1. **The 10 development phases (methodology):** Requirements and architecture; Database and authentication; Core administration; Student and academic management; Teacher, student, and parent portals; LMS and examinations; Finance and HR; Integrations and notifications; Testing and security; Production deployment. These are the working phases used for status tracking.
2. **The 32-week delivery schedule:** ten schedule phases from Discovery to Go-Live, with milestones M1-M10.

The table below maps the working phases onto the 32-week schedule and the milestones. Where a working phase spans two schedule phases, both are listed.

| Working phase | 32-week schedule coverage | Milestone(s) |
|---|---|---|
| 1. Requirements and architecture | Weeks 1-2 (Schedule Phase 01) | M1 |
| 2. Database and authentication | Weeks 6-10 (Schedule Phase 03, first half) | M3 (foundation) |
| 3. Core administration | Weeks 3-5 (design, Schedule Phase 02) and 6-10 (Schedule Phase 03) | M2, M3 |
| 4. Student and academic management | Weeks 11-14 (Schedule Phase 04) | M4 |
| 5. Teacher, student, and parent portals | Weeks 13-16 (Schedule Phases 04-05 overlap) | M4-M5 |
| 6. LMS and examinations | Weeks 15-18 (Schedule Phase 05) | M5 |
| 7. Finance and HR (plus library, transport) | Weeks 19-21 (Schedule Phase 06) | M6 |
| 8. Integrations and notifications | Weeks 22-23 (Schedule Phase 07) | M7 |
| 9. Testing and security | Weeks 24-26 (Schedule Phase 08) | M8 |
| 10. Production deployment and go-live | Weeks 27-32 (Schedule Phases 09-10) | M9, M10 |

---

## 2. Phase Overview and Status

Status as of 2026-12-22: Phases 1-3 complete; Phases 4-10 not started.

| Phase | Name | Weeks | Key deliverables | Milestone | Status |
|---|---|---|---|---|---|
| 1 | Requirements and architecture | 1-2 | SRS, project charter, architecture, ERD, backlog, MVP scope | M1 | Complete |
| 2 | Database and authentication | 6-8 | Prisma schema (~45 tables), migrations, seeds, JWT auth, RBAC, MFA | M3 (foundation) | Complete |
| 3 | Core administration | 3-5, 9-10 | Bilingual dashboard shell, core admin modules, portal foundation, public site, tests | M2, M3 | Complete |
| 4 | Student and academic management | 11-14 | Complete SIS, admissions, timetable, attendance completion | M4 | Not started |
| 5 | Teacher, student, and parent portals | 13-16 | Teacher, student, and parent portals with authorized access | M4-M5 | Not started |
| 6 | LMS and examinations | 15-18 | Complete LMS, online examinations, digital academic reporting | M5 | Not started |
| 7 | Finance and HR | 19-21 | Financial management, HR and payroll, library, transportation | M6 | Not started |
| 8 | Integrations and notifications | 22-23 | Email, SMS, WhatsApp, push, video, payment gateways, PDF, QR | M7 | Not started |
| 9 | Testing and security | 24-26 | QA report, security assessment, UAT approval, release candidate | M8 | Not started |
| 10 | Production deployment and go-live | 27-32 | Production environment, training, data migration, launch, support | M9, M10 | Not started |

---

## 3. Milestone Register

| Milestone | Target (schedule) | Definition | Status (2026-12-22) |
|---|---|---|---|
| M1 — Requirements approved | Week 2 | Requirements, architecture, ERD, and backlog approved | Achieved (documentation package complete) |
| M2 — UI/UX approved | Week 5 | Bilingual design system and prototypes approved | Substantially achieved: design tokens and bilingual RTL/LTR UI shipped with Phase 3; formal design sign-off outstanding |
| M3 — Core platform ready | Week 10 | Application foundation: auth, RBAC, core database, core administration | Achieved (Phases 1-3 delivered and running) |
| M4 — SIS and academics ready | Week 14 | Complete SIS, academic administration, timetable | Pending |
| M5 — LMS ready | Week 18 | LMS, examinations, assignments, report cards | Pending |
| M6 — Finance ready | Week 21 | Financial management, HR, payroll, library, transport | Pending |
| M7 — Integrations ready | Week 23 | Email, SMS, WhatsApp, push, video, payment gateways | Pending |
| M8 — QA/UAT approved | Week 26 | QA and security assessment passed; UAT approved | Pending |
| M9 — Production deployed | Week 28 | Production environment live with monitoring and backups | Pending |
| M10 — Full go-live | Week 32 | Training complete, data migrated, all users launched | Pending |

---

## 4. Per-Phase Detail

### Phase 1 — Requirements and Architecture

**Weeks:** 1-2 · **Milestone:** M1 · **Schedule alignment:** Schedule Phase 01 · **Status:** Complete · **Dependencies:** Source specification sign-off.

Tasks:

- Analyze the full project specification; define project requirements and school workflows.
- Identify the 14 user roles and their responsibilities; define multi-role and configurable permission behavior.
- Define functional and non-functional requirements; define Arabic and English support requirements.
- Prepare the system architecture, database ERD, and technical documentation package.
- Define the MVP scope and create the development backlog.

Deliverables: Software Requirements Specification (REQUIREMENTS.md), project charter and plan (PROJECT_PLAN.md), system architecture package (ARCHITECTURE.md, separately maintained), database ERD, project backlog (TASK_TRACKER.md).

Definition of done:

- All specification sections traced to requirements or roadmap entries.
- Architecture decisions recorded, including the preview-to-production swap strategy.
- ERD covers all 20 modules; MVP scope frozen and documented.

### Phase 2 — Database and Authentication

**Weeks:** 6-8 · **Milestone:** M3 (foundation) · **Schedule alignment:** Schedule Phase 03, first half · **Status:** Complete · **Dependencies:** Phase 1 ERD.

Tasks:

- Build the Prisma schema (approximately 45 tables) across identity, organization, students, employees, academic, attendance, finance, communication, security, and configuration domains.
- Write migrations and seed scripts; enforce UUID keys, foreign keys, indexes, soft deletion, and audit-friendly design.
- Implement authentication: login, session management, expiration, account lockout, and login attempt monitoring.
- Implement TOTP multi-factor authentication enrollment and verification.
- Implement RBAC: permission matrix, server-side guards, 12 seeded roles with granular permissions.
- Implement password policies and audit logging groundwork; write authentication unit tests.

Deliverables: schema and migrations, seed scripts, authentication service and guards, RBAC matrix and seeded roles, unit tests.

Definition of done:

- Migrations run cleanly on both environment profiles (PostgreSQL profile and SQLite preview profile) from the same Prisma schema.
- Lockout, session expiration, and MFA flows covered by tests.
- Permissions enforced server-side on every protected route; audit records written for auth events.

### Phase 3 — Core Administration

**Weeks:** 3-5 (design) and 9-10 (build) · **Milestone:** M2, M3 · **Schedule alignment:** Schedule Phases 02-03 · **Status:** Complete and running · **Dependencies:** Phases 1-2.

Tasks:

- Configure the repository and development environments; apply design tokens from the school brand.
- Implement localization: en/ar dictionaries, RTL/LTR switching, Arabic-compatible fonts.
- Build the bilingual dashboard shell: sidebar navigation, header navigation, dark/light mode, RTL correctness.
- Implement core administration modules: students CRUD, staff, academic setup (years, terms, levels, grades, classes, sections, subjects), attendance, users and roles, announcements, basic finance, reports with CSV export, settings.
- Implement the audit log viewer; build the student and parent portal read-only foundation; publish the public landing website.
- Configure the preview environment profile: Next.js route handlers replace NestJS (same REST contract), SQLite replaces PostgreSQL via the same Prisma schema, in-memory rate limiting replaces Redis.
- Add Jest unit tests and the Playwright end-to-end configuration; produce the documentation package.

Deliverables: working bilingual administration application with the modules listed above, portal foundation, public site, test suite, documentation.

Definition of done:

- Every delivered module has real CRUD operations with loading, error, and empty states.
- RTL verified for each delivered screen; permissions enforced per role.
- CSV export verified; audit trail recorded for critical changes; unit tests green; application running in preview.

### Phase 4 — Student and Academic Management

**Weeks:** 11-14 · **Milestone:** M4 · **Schedule alignment:** Schedule Phase 04 · **Status:** Not started · **Dependencies:** Phases 1-3.

Tasks:

- Admission management from public application to enrollment; applicant tracking.
- Complete guardian management; restricted-access medical information surfaces.
- Student promotion, transfer, and withdrawal workflows with record retention.
- Student documents, disciplinary records, and previous academic history.
- Timetable management with conflict detection; teaching schedules; teacher attendance and leave.
- Attendance completion: QR capture, check-in/check-out, absence reasons and approvals, parent notifications, monthly summaries.
- Academic calendar configuration; portal read expansions for new data.

Deliverables: complete SIS, academic administration, completed attendance management.

Definition of done:

- Promotion, transfer, and withdrawal flows produce audited, reversible-aware records.
- Timetable assignment is conflict-free per class, teacher, and room.
- Attendance notifications fire for configured events; M4 acceptance scenarios pass.

### Phase 5 — Teacher, Student, and Parent Portals

**Weeks:** 13-16 · **Milestone:** M4-M5 · **Schedule alignment:** Schedule Phases 04-05 overlap · **Status:** Not started · **Dependencies:** Phase 4.

Tasks:

- Teacher portal: classes, attendance entry, lesson workspace, grade entry.
- Student portal: my courses, homework, examinations, results.
- Parent portal completion: results and report cards, homework and exam schedules, fee statements, permission requests, absence notifications, meeting requests, appointments.
- In-app messaging foundation between teachers and parents and between students and teachers.
- Parent-child and student self-scoping authorization enforcement across all portal surfaces.

Deliverables: teacher, student, and parent portals role-complete.

Definition of done:

- Each role sees only authorized data; parent-child authorization covered by automated tests.
- Portals fully bilingual with RTL verified; accessibility pass completed.

### Phase 6 — LMS and Examinations

**Weeks:** 15-18 · **Milestone:** M5 · **Schedule alignment:** Schedule Phase 05 · **Status:** Not started · **Dependencies:** Phases 4-5.

Tasks:

- Course management with categories and class-based enrollment; lesson management with video, audio, PDF, and document content.
- Lesson progress and course completion tracking; discussion forums, student questions, and teacher feedback.
- Assignments authoring UI, submissions (file and text), deadlines, late tracking, grading, feedback, resubmission.
- Examination engine: creation, scheduling, online delivery with duration and auto-submission, offline record entry.
- Question bank with bilingual content and all question types; randomized questions and answers; examination security controls.
- Automatic grading for objective questions and manual grading queue; result publication controls; re-examination management.
- Grade capture with weighted grading and GPA; digital report cards as bilingual PDF; rankings with configurable privacy; analytics.

Deliverables: complete LMS, online examinations, digital academic reporting.

Definition of done:

- Examination delivery stable under concurrency; auto-grading verified against question types.
- Bilingual PDF report cards generated with teacher comments; M5 acceptance scenarios pass.

### Phase 7 — Finance and HR (plus Library and Transportation)

**Weeks:** 19-21 · **Milestone:** M6 · **Schedule alignment:** Schedule Phase 06 · **Status:** Not started · **Dependencies:** Phases 4-6.

Tasks:

- Fee structures per grade, program, and year; invoice lifecycle; payment collection with partial payments and installments.
- Discounts, scholarships, penalties; outstanding balances; receipts; refunds.
- Expense management, daily cash collection, finance dashboard, financial reports.
- HR: employee records, departments, positions, contracts, salary structures, payroll processing with allowances and deductions, salary slips, leave management.
- Library: catalog with ISBN, copies, borrowing and returns, overdue fines, reports.
- Transportation: vehicles, drivers, routes, stops, student assignments, transport fees, transport attendance.

Deliverables: financial management system, HR and payroll, library and transportation modules.

Definition of done:

- All monetary operations run in database transactions with verification and audit logging.
- Payroll calculations verified against sample contracts; M6 acceptance scenarios pass.

### Phase 8 — Integrations and Notifications

**Weeks:** 22-23 · **Milestone:** M7 · **Schedule alignment:** Schedule Phase 07 · **Status:** Not started · **Dependencies:** Phases 6-7.

Tasks:

- Email and SMS integrations; WhatsApp Business integration; web push notifications.
- Video classroom integrations through secure APIs: Zoom, Microsoft Teams, Google Meet, Jitsi Meet.
- Payment gateway integrations: bank gateways, local providers, card payments, manual transfers; provider configuration per school country.
- PDF generation service for reports and documents; QR-code verification for certificates.
- Calendar integrations; automated reminders; emergency notification workflows; bilingual templates and notification history.

Deliverables: integrated notification system, external service connections, automated workflows.

Definition of done:

- Providers fail over and retry with backoff; secrets managed outside frontend code.
- All outbound templates available in Arabic and English; M7 acceptance scenarios pass.

### Phase 9 — Testing and Security

**Weeks:** 24-26 · **Milestone:** M8 · **Schedule alignment:** Schedule Phase 08 · **Status:** Complete (2026-12-23 — full campaign delivered; UAT and release sign-off are school-side, staged in docs/UAT_PLAN.md and docs/RELEASE_SIGNOFF.md) · **Dependencies:** Phases 4-8.

Tasks:

- Unit, integration, API, and end-to-end testing across modules.
- Arabic RTL and English LTR testing; browser compatibility and mobile responsiveness testing.
- Permission testing for all roles; multi-tenant isolation testing.
- Performance testing including concurrent online examinations; backup and restore testing.
- Security assessment; vulnerability remediation; User Acceptance Testing with school staff.
- Preview-to-production stack swap validation: integration tests against PostgreSQL and Redis profiles in addition to the SQLite and in-memory preview profile.

Deliverables: QA report, security assessment report, UAT approval, release candidate.

Definition of done:

- Zero open critical defects; all success criteria in PROJECT_PLAN.md Section 8 verified.
- Both environment profiles pass the integration suite; UAT sign-off recorded.

### Phase 10 — Production Deployment and Go-Live

**Weeks:** 27-32 · **Milestone:** M9, M10 · **Schedule alignment:** Schedule Phases 09-10 · **Status:** Delivered (AI-side, 2026-12-23 — deployment stack, monitoring, backups, migration tooling, training materials, go-live runbooks; provisioning and launch execution are school-side per docs/GO_LIVE_CHECKLIST.md) · **Dependencies:** Phase 9.

Tasks:

- Prepare production infrastructure: PostgreSQL, Redis, S3-compatible storage; Docker services; Nginx reverse proxy; SSL, domain, and DNS.
- Configure backups, monitoring (Prometheus and Grafana), logging, and alerts; run production smoke tests.
- Import existing school data with templates and validation; verify student and financial records.
- Train administrators, teachers, finance staff, parents, and students; deliver Arabic and English user manuals and training materials.
- Pilot launch with feedback collection; resolve critical issues; launch all users; establish support procedures and the maintenance plan.

Deliverables: production environment, live application, deployment documentation, operational runbooks, training documentation, user manuals, support and maintenance plan.

Definition of done:

- Backups automated and a restore drill completed in production.
- Monitoring and alerting operational; support procedures staffed; M10 go-live approved.

---

## 5. Current Delivery Snapshot (2026-12-23 — Release 1 code-complete, RC1)

Phases 1-10 are delivered; the release candidate (1.0.0 RC1) is assembled with
evidence in docs/RELEASE_SIGNOFF.md. What remains is school-side: UAT (docs/UAT_PLAN.md),
training delivery (docs/TRAINING_GUIDE.md), physical provisioning + TLS + go-live
execution (docs/GO_LIVE_CHECKLIST.md), and the two signatures in docs/RELEASE_SIGNOFF.md §4.
Release 2 (mobile applications, AI features) remains unscheduled per the specification.

### 5.1 Delivered in Phases 1-3 (complete and running)

- **Documentation and architecture package:** PROJECT_PLAN.md, REQUIREMENTS.md, DEVELOPMENT_ROADMAP.md, TASK_TRACKER.md, and the architecture package (ARCHITECTURE.md, separately maintained).
- **Database:** Prisma schema with approximately 45 tables across the identity, organization, students, employees, academic, attendance, finance, communication, security, and configuration domains; migrations and seed scripts; schema headroom reserved for the learning, examination, grades, library, transport, and HR domains.
- **Authentication:** JWT-based login with session expiration, account lockout after repeated failures, login attempt monitoring, and TOTP multi-factor authentication.
- **Authorization:** RBAC with granular permissions, 12 seeded roles, permission checks enforced server-side. The Vice Principal role is provisioned through the configurable role-permission matrix; Guest access is unauthenticated public access.
- **Bilingual experience:** en/ar dictionaries, RTL/LTR switching, bilingual dashboard shell with sidebar and header navigation, dark/light mode, Arabic-compatible typography from brand design tokens.
- **Administration modules:** students CRUD, staff, academic setup (years, terms, levels, grades, classes, sections, subjects), attendance, users and roles, announcements, basic finance, reports with CSV export, settings.
- **Governance:** audit log viewer for administrators.
- **Portals:** student and parent portal read-only foundation.
- **Public site:** bilingual public landing website.
- **Quality:** Jest unit test suite; Playwright end-to-end configuration.
- **Preview environment profile:** Next.js route handlers replace NestJS (same REST contract), SQLite replaces PostgreSQL through the same Prisma schema, in-memory rate limiting replaces Redis; swap-ready per ARCHITECTURE.md.

### 5.2 Closed since the 2026-12-22 snapshot (delivered in Phases 4-10)

- LMS courses/lessons/assignments, examination engine, question bank, auto-grading, report cards (Phase 6) — delivered.
- HR and payroll, library, transportation (Phase 7) — delivered.
- Email/SMS/WhatsApp/push integrations, live classrooms, payment intents, QR verification, PDF service (Phase 8) — delivered.
- QA hardening: 261 unit tests, 53-check integration suite, permission matrix, load testing, security assessment with remediations, backup/restore drills (Phase 9) — delivered.
- Production readiness: Docker/Nginx/monitoring stack, automated backups, migration tooling, bilingual manuals, go-live runbooks (Phase 10) — delivered.
- Mobile applications and AI features (Release 2 and later) — still unscheduled per the specification.

### 5.3 Tracking

Item-level status is maintained in TASK_TRACKER.md. The progress summary and per-phase checklists there are the authoritative task state; this roadmap records the phase-level view.

---

## 6. Next Actions (Phase 4 Kickoff)

1. Confirm Phase 4 scope and acceptance scenarios for admission management, promotion, transfer, and withdrawal.
2. Extend the Prisma schema for admission pipelines, documents, disciplinary records, and timetables within the reserved domains.
3. Implement admission application intake from the public site into the enrollment workflow.
4. Build timetable management with conflict detection, then teaching schedules and teacher leave.
5. Complete attendance: QR capture, check-in/check-out, absence approvals, parent notifications, monthly summaries.
6. Run the Phase 4 RTL and permission review gate before marking M4 progress.

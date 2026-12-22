# FAYA-Online-School — Requirements Specification

| Field | Value |
|---|---|
| Project | FAYA-Online-School — Bilingual School Management System and LMS |
| Document | REQUIREMENTS.md |
| Version | 1.0 |
| Date | 2026-12-22 (Asia/Aden) |
| Maintained by | AI Agent (documentation task 2-a) |
| Source | FAYA-Online-School-Plan.md (full project specification) |
| Related | PROJECT_PLAN.md, DEVELOPMENT_ROADMAP.md, TASK_TRACKER.md, ARCHITECTURE.md |

---

## 1. Introduction

### 1.1 Purpose

This document defines the user roles, functional requirements, non-functional requirements, and language and localization requirements for FAYA-Online-School. It is the single source of truth for what the system must do; how it is built is documented in ARCHITECTURE.md.

### 1.2 Scope and environment profiles

Requirements are written against behavior, not infrastructure, and therefore apply to both environment profiles:

- **Production target:** Next.js + TypeScript + Tailwind + shadcn/ui frontend; NestJS REST API; PostgreSQL + Prisma; Redis cache; S3 storage; WebSockets; Docker + Nginx; Jest + Playwright.
- **Preview environment (current working build):** Next.js route handlers replace NestJS (same REST contract), SQLite replaces PostgreSQL through the same Prisma schema, and in-memory rate limiting replaces Redis. This adaptation is swap-ready and documented in ARCHITECTURE.md.

### 1.3 Priority definitions

| Priority | Meaning |
|---|---|
| MVP | Required for Release 1.0 (initial production release, per the specification's MVP scope) |
| R1.1 | First enhancement release after 1.0; delivered within the Release 1 program where the schedule allows |
| Future | Later releases (Release 2+), including conditional and integration-dependent capabilities |

### 1.4 Identifier conventions

- Functional requirements: `FR-<MODULE>-<nnn>` where `<MODULE>` is a stable module acronym (for example `FR-SIS-001`).
- Non-functional requirements: `NFR-<CATEGORY>-<nnn>`.
- Identifiers are stable: they are never renumbered or reused; superseded requirements are marked deprecated in place.

---

## 2. User Roles and Responsibilities

The platform implements Role-Based Access Control (RBAC) with granular, school-configurable permissions.

| ID | Role | Core responsibilities |
|---|---|---|
| R-01 | Super Administrator | Full platform management across schools, branches, and system configuration |
| R-02 | School Administrator | School configuration and daily operations administration |
| R-03 | Principal | Academic and administrative supervision, approvals, oversight |
| R-04 | Vice Principal | Daily school operations support and delegated supervision |
| R-05 | Academic Manager | Curriculum and academic management, grading configuration, timetables |
| R-06 | Teacher | Classes, lessons, attendance, grading, homework, communication |
| R-07 | Student | Courses, homework, examinations, results, learning materials |
| R-08 | Parent / Guardian | Children, attendance, results, payments, requests, communication |
| R-09 | Accountant | Fees, invoices, payments, expenses, financial reports |
| R-10 | Admission Officer | Applications, enrollment pipeline, applicant tracking |
| R-11 | Librarian | Books, copies, borrowing, returns, fines, library reports |
| R-12 | HR Manager | Staff records, contracts, payroll, leaves, performance reviews |
| R-13 | IT Support | Technical support, user administration assistance, system monitoring |
| R-14 | Guest | Public website and admission information (unauthenticated access only) |

Notes:

1. **Multi-role users.** A user may hold more than one role (for example, a Vice Principal who also teaches, or an Academic Manager who also supervises admissions). Effective permissions are the union of the permissions granted by each assigned role.
2. **Configurable permissions.** Permissions are configurable by the school: roles are containers for granular permissions, and administrators can adjust role-permission assignments without code changes.
3. **Current seeding.** The Phase 1-3 delivery seeds 12 assignable roles with granular permissions. The Vice Principal role is provisioned through the configurable role-permission matrix, and the Guest role is realized as unauthenticated public access rather than a login account.
4. **Parent-child authorization.** Parent and guardian accounts can access only the students linked to them; this restriction is enforced server-side (see NFR-PRIV-002).

---

## 3. Functional Requirements

Each module below maps to one of the 20 system modules in the specification. Priorities follow Section 1.3. Bilingual content fields follow the `nameEn` / `nameAr` naming pattern throughout the data model and API.

### 3.1 Module 01 — Public Website and School Portal (FR-WEB)

| ID | Requirement | Priority |
|---|---|---|
| FR-WEB-001 | Public bilingual homepage presenting school identity, highlights, and calls to action in Arabic and English | MVP |
| FR-WEB-002 | About pages covering mission, vision, academic programs, and school branches and campuses with bilingual content | MVP |
| FR-WEB-003 | News, announcements, events, and photo and video galleries with bilingual publishing | MVP |
| FR-WEB-004 | Online admission application with admission requirements and applicant status tracking | MVP |
| FR-WEB-005 | Contact forms, frequently asked questions, and downloadable school documents | MVP |
| FR-WEB-006 | SEO management: metadata, sitemap, structured data, and social preview tags | R1.1 |
| FR-WEB-007 | Public academic calendar and branch information pages | R1.1 |

### 3.2 Module 02 — Dashboard and Administration (FR-DASH)

| ID | Requirement | Priority |
|---|---|---|
| FR-DASH-001 | Role-scoped administration dashboard with KPI cards for total students, teachers and employees, active academic year, and classes and sections | MVP |
| FR-DASH-002 | Attendance statistics widgets on the administration dashboard | MVP |
| FR-DASH-003 | Financial statistics and pending payments widgets | MVP |
| FR-DASH-004 | Pending admission applications, recent activity feed, and system alerts | MVP |
| FR-DASH-005 | Examination statistics and upcoming examinations widgets | R1.1 |
| FR-DASH-006 | Customizable dashboard widgets per user | R1.1 |
| FR-DASH-007 | Branch-level dashboards with export of dashboard summaries to PDF and Excel | R1.1 |

### 3.3 Module 03 — Student Information Management (FR-SIS)

| ID | Requirement | Priority |
|---|---|---|
| FR-SIS-001 | Student registration with auto-generated unique student ID per school | MVP |
| FR-SIS-002 | Bilingual student profile: nameEn/nameAr, photograph, date of birth, gender, nationality, address, and contact details | MVP |
| FR-SIS-003 | Guardian linkage with relationship type, custody flags, multiple children per guardian account, and emergency contacts | MVP |
| FR-SIS-004 | Medical information stored with restricted, permission-gated access | MVP |
| FR-SIS-005 | Enrollment records and class assignment per academic year | MVP |
| FR-SIS-006 | Student status lifecycle: active, inactive, graduated, withdrawn, transferred | MVP |
| FR-SIS-007 | Student change history with a complete audit trail | MVP |
| FR-SIS-008 | Student promotion processing with rules and bulk operations | R1.1 |
| FR-SIS-009 | Student transfer between classes, sections, and branches | R1.1 |
| FR-SIS-010 | Student withdrawal workflow with record retention | R1.1 |
| FR-SIS-011 | Student document upload with type classification and verification status | R1.1 |
| FR-SIS-012 | Disciplinary records and previous academic history | R1.1 |

### 3.4 Module 04 — Parent and Guardian Portal (FR-PRN)

| ID | Requirement | Priority |
|---|---|---|
| FR-PRN-001 | Parent dashboard with a multi-child selector under one account | MVP |
| FR-PRN-002 | View child attendance records | MVP |
| FR-PRN-003 | View school announcements and emergency announcements | MVP |
| FR-PRN-004 | View fee statements and current payment status | MVP |
| FR-PRN-005 | View academic results and download report cards | MVP |
| FR-PRN-006 | Homework and assignment tracking per child | MVP |
| FR-PRN-007 | Examination schedules per child | MVP |
| FR-PRN-008 | Online payments with downloadable receipts | R1.1 |
| FR-PRN-009 | Permission requests, absence notifications, meeting requests, and parent-teacher appointments | R1.1 |
| FR-PRN-010 | Teacher communication and student progress monitoring | R1.1 |

### 3.5 Module 05 — Teacher Management (FR-TM)

| ID | Requirement | Priority |
|---|---|---|
| FR-TM-001 | Teacher profiles with employee ID, qualifications, employment details, and photograph | MVP |
| FR-TM-002 | Subject and class assignments per teacher | MVP |
| FR-TM-003 | Teaching schedules and timetable views | MVP |
| FR-TM-004 | Teacher attendance and leave management | R1.1 |
| FR-TM-005 | Digital teaching materials and lesson planning workspace | R1.1 |
| FR-TM-006 | Teacher workload reports and payroll integration hooks | R1.1 |

### 3.6 Module 06 — Academic Management (FR-ACAD)

| ID | Requirement | Priority |
|---|---|---|
| FR-ACAD-001 | Academic years with active-year selection | MVP |
| FR-ACAD-002 | Terms and semesters per academic year | MVP |
| FR-ACAD-003 | Education levels, grades, classes, and sections | MVP |
| FR-ACAD-004 | Subjects with bilingual names (nameEn/nameAr) and curriculum linkage | MVP |
| FR-ACAD-005 | Teacher assignments per subject and class | MVP |
| FR-ACAD-006 | Class schedules, timetable management, and academic calendar configuration | MVP |
| FR-ACAD-007 | Grading systems and assessment weight configuration | MVP |
| FR-ACAD-008 | Curriculum management and subject allocation | R1.1 |
| FR-ACAD-009 | Promotion rules and academic transcripts | R1.1 |
| FR-ACAD-010 | Academic policies configuration | R1.1 |

### 3.7 Module 07 — Online Learning and LMS (FR-LMS)

| ID | Requirement | Priority |
|---|---|---|
| FR-LMS-001 | Online courses with categories and class-based enrollment | MVP |
| FR-LMS-002 | Digital lessons with rich text, video, audio, PDF, and document content | MVP |
| FR-LMS-003 | Learning materials library with secure upload and download | MVP |
| FR-LMS-004 | Lesson progress tracking and course completion tracking | R1.1 |
| FR-LMS-005 | Live virtual classes through secure API integrations (Zoom, Microsoft Teams, Google Meet, Jitsi Meet) | R1.1 |
| FR-LMS-006 | Discussion forums, student questions, and teacher feedback | R1.1 |
| FR-LMS-007 | Learning certificates upon course completion | R1.1 |
| FR-LMS-008 | Realtime classroom presence and session notifications over WebSockets | R1.1 |
| FR-LMS-009 | Course completion analytics for teachers and academic managers | R1.1 |
| FR-LMS-010 | Interactive learning content and activities | Future |

### 3.8 Module 08 — Attendance Management (FR-ATT)

| ID | Requirement | Priority |
|---|---|---|
| FR-ATT-001 | Daily class-based student attendance with present, absent, late, and excused states | MVP |
| FR-ATT-002 | Manual attendance entry by teachers with per-session records | MVP |
| FR-ATT-003 | Late arrival and early departure tracking with check-in and check-out times | MVP |
| FR-ATT-004 | QR-code attendance capture | R1.1 |
| FR-ATT-005 | Teacher and employee attendance | R1.1 |
| FR-ATT-006 | Absence reasons and approval workflow | R1.1 |
| FR-ATT-007 | Parent notifications for absences | R1.1 |
| FR-ATT-008 | Attendance reports, percentages, and monthly summaries | MVP |

### 3.9 Module 09 — Examination and Assessment (FR-EXAM)

| ID | Requirement | Priority |
|---|---|---|
| FR-EXAM-001 | Examination creation and scheduling per class, subject, and term | MVP |
| FR-EXAM-002 | Online examinations with duration limits and automatic submission | MVP |
| FR-EXAM-003 | Offline examination record entry for paper-based examinations | MVP |
| FR-EXAM-004 | Question types: multiple choice, true or false, short answer, long answer, essay, and matching | MVP |
| FR-EXAM-005 | Question banks per subject and grade with bilingual content | MVP |
| FR-EXAM-006 | Randomized question and answer ordering | MVP |
| FR-EXAM-007 | Automatic grading for objective questions and manual grading for subjective answers | MVP |
| FR-EXAM-008 | Examination security controls: session binding, attempt limits, and anti-tamper checks | MVP |
| FR-EXAM-009 | Controlled result publication per examination | MVP |
| FR-EXAM-010 | Re-examination management | R1.1 |
| FR-EXAM-011 | Examination analytics for teachers and academic managers | R1.1 |

### 3.10 Module 10 — Grades and Report Cards (FR-GRADE)

| ID | Requirement | Priority |
|---|---|---|
| FR-GRADE-001 | Grade capture from assignments, quizzes, midterms, final examinations, practical assessments, and participation | MVP |
| FR-GRADE-002 | Weighted grading per assessment type and subject | MVP |
| FR-GRADE-003 | GPA calculation where applicable | R1.1 |
| FR-GRADE-004 | Class rankings with configurable privacy | R1.1 |
| FR-GRADE-005 | Subject performance and academic performance analytics | R1.1 |
| FR-GRADE-006 | Digital report cards with bilingual PDF generation | MVP |
| FR-GRADE-007 | Parent result notifications | MVP |
| FR-GRADE-008 | Teacher comments on report cards | MVP |
| FR-GRADE-009 | Academic promotion recommendations | R1.1 |

### 3.11 Module 11 — Homework and Assignments (FR-HW)

| ID | Requirement | Priority |
|---|---|---|
| FR-HW-001 | Assignment creation with attachments and class assignment | MVP |
| FR-HW-002 | Submission deadlines and late submission tracking | MVP |
| FR-HW-003 | Online submission with file uploads and text entries | MVP |
| FR-HW-004 | Teacher grading and feedback | MVP |
| FR-HW-005 | Assignment resubmission workflow | MVP |
| FR-HW-006 | Homework reminders and completion reports | MVP |

### 3.12 Module 12 — Financial Management and Fees (FR-FIN)

| ID | Requirement | Priority |
|---|---|---|
| FR-FIN-001 | Fee types: tuition, admission, registration, transportation, books and supplies, additional services, with bilingual names | MVP |
| FR-FIN-002 | Fee structures per grade, program, and academic year | MVP |
| FR-FIN-003 | Student invoices with line items | MVP |
| FR-FIN-004 | Payment collection including partial payments | MVP |
| FR-FIN-005 | Outstanding balance tracking and parent fee statements | MVP |
| FR-FIN-006 | Payment receipts | MVP |
| FR-FIN-007 | Installment plans | R1.1 |
| FR-FIN-008 | Discounts, scholarships, and financial penalties | R1.1 |
| FR-FIN-009 | Refund management | R1.1 |
| FR-FIN-010 | Expense management and daily cash collection | R1.1 |
| FR-FIN-011 | Financial reporting with export support | MVP |
| FR-FIN-012 | Parent online payments via configurable gateways: bank gateways, local providers, card payments, manual bank transfers, cash registration | R1.1 |

### 3.13 Module 13 — Library Management (FR-LIB)

| ID | Requirement | Priority |
|---|---|---|
| FR-LIB-001 | Book registration with ISBN, categories, authors, and publishers | R1.1 |
| FR-LIB-002 | Book inventory and copy management | R1.1 |
| FR-LIB-003 | Book borrowing and returns with due dates | R1.1 |
| FR-LIB-004 | Overdue notifications, library fines, and lost or damaged book handling | R1.1 |
| FR-LIB-005 | Student borrowing history and library reports | R1.1 |

### 3.14 Module 14 — Transportation Management (FR-TRANS)

| ID | Requirement | Priority |
|---|---|---|
| FR-TRANS-001 | School buses, drivers, and bus assistants with vehicle records | R1.1 |
| FR-TRANS-002 | Routes and bus stops management | R1.1 |
| FR-TRANS-003 | Student bus assignments | R1.1 |
| FR-TRANS-004 | Transportation fees linked to the finance module | R1.1 |
| FR-TRANS-005 | Transportation attendance and parent transportation notifications | R1.1 |
| FR-TRANS-006 | GPS integration and bus tracking where supported | Future |

### 3.15 Module 15 — HR and Payroll (FR-HR)

| ID | Requirement | Priority |
|---|---|---|
| FR-HR-001 | Employee records with departments and job positions | R1.1 |
| FR-HR-002 | Employment contracts and employee documents | R1.1 |
| FR-HR-003 | Salary structures | R1.1 |
| FR-HR-004 | Payroll processing with allowances and deductions | R1.1 |
| FR-HR-005 | Leave applications and approvals | R1.1 |
| FR-HR-006 | Performance reviews | R1.1 |
| FR-HR-007 | Payroll reports and salary slips | R1.1 |

### 3.16 Module 16 — Communication and Notifications (FR-COMM)

| ID | Requirement | Priority |
|---|---|---|
| FR-COMM-001 | School announcements targeted by role, class, or branch | MVP |
| FR-COMM-002 | Internal messaging between teachers and parents and between students and teachers | R1.1 |
| FR-COMM-003 | Email notifications | R1.1 |
| FR-COMM-004 | SMS notifications | R1.1 |
| FR-COMM-005 | WhatsApp Business integration | R1.1 |
| FR-COMM-006 | Web push notifications | R1.1 |
| FR-COMM-007 | Bilingual notification templates, automated reminders, emergency notifications, and notification history | MVP |

### 3.17 Module 17 — Calendar and Events (FR-CAL)

| ID | Requirement | Priority |
|---|---|---|
| FR-CAL-001 | Academic calendar with terms and school holidays | R1.1 |
| FR-CAL-002 | Examination calendar | R1.1 |
| FR-CAL-003 | School events, parent meetings, and teacher meetings with event registration | R1.1 |
| FR-CAL-004 | Assignment deadlines and class schedule calendar views | R1.1 |
| FR-CAL-005 | Calendar reminders | R1.1 |

### 3.18 Module 18 — Reports and Business Intelligence (FR-RPT)

| ID | Requirement | Priority |
|---|---|---|
| FR-RPT-001 | Standard report set: students, attendance, academic, examination, financial, teacher, HR, and admission reports, with CSV export | MVP |
| FR-RPT-002 | Export to PDF and Excel in addition to CSV | R1.1 |
| FR-RPT-003 | Class performance and subject performance reports | R1.1 |
| FR-RPT-004 | Branch comparison and student retention analysis | R1.1 |
| FR-RPT-005 | Revenue and outstanding fees reports | R1.1 |
| FR-RPT-006 | Custom report builder | R1.1 |
| FR-RPT-007 | Interactive charts and dashboards | R1.1 |

### 3.19 Module 19 — Document and Certificate Management (FR-DOC)

| ID | Requirement | Priority |
|---|---|---|
| FR-DOC-001 | Student and teacher ID cards | R1.1 |
| FR-DOC-002 | Certificates: enrollment, attendance, graduation, and transfer | R1.1 |
| FR-DOC-003 | Academic transcripts and fee receipts as bilingual PDF documents | R1.1 |
| FR-DOC-004 | Bilingual document templates with QR-code verification | R1.1 |
| FR-DOC-005 | Official school letters | R1.1 |
| FR-DOC-006 | Digital signatures where legally supported | Future |

### 3.20 Module 20 — System Administration and Security (FR-SEC)

| ID | Requirement | Priority |
|---|---|---|
| FR-SEC-001 | User management with activation, deactivation, and password reset | MVP |
| FR-SEC-002 | Role and permission management configurable by the school with granular permissions | MVP |
| FR-SEC-003 | Multi-factor authentication with TOTP enrollment and verification | MVP |
| FR-SEC-004 | Password policies with secure hashing | MVP |
| FR-SEC-005 | Session management, expiration, account lockout, and login history | MVP |
| FR-SEC-006 | Audit logs for critical actions with an administrator viewer | MVP |
| FR-SEC-007 | Automated database and file backups with documented restoration | MVP |
| FR-SEC-008 | Multi-school and multi-branch configuration with tenant isolation | MVP |
| FR-SEC-009 | IP restrictions and network access control | R1.1 |
| FR-SEC-010 | API management, integration management, and system configuration | R1.1 |
| FR-SEC-011 | Error and performance monitoring with security alerts | R1.1 |
| FR-SEC-012 | Data retention policies and privacy and consent management | R1.1 |

---

## 4. Non-Functional Requirements

### 4.1 Performance (NFR-PERF)

| ID | Requirement |
|---|---|
| NFR-PERF-001 | API p95 response time of 500 ms or less for standard CRUD operations under normal load |
| NFR-PERF-002 | Largest Contentful Paint of 2.5 s or less on typical connections; dashboard initial load within 3 s |
| NFR-PERF-003 | Online examination delivery sustained at 300 or more concurrent students per school without degradation |

### 4.2 Scalability (NFR-SCALE)

| ID | Requirement |
|---|---|
| NFR-SCALE-001 | Multi-school, multi-branch, multi-year data model with tenant isolation designed in from day one |
| NFR-SCALE-002 | Modular monolith architecture that permits later extraction of services without rewrite |
| NFR-SCALE-003 | All list endpoints paginated and filterable; hot read paths cached (Redis in production); stateless application tier for horizontal scaling |

### 4.3 Availability (NFR-AVAIL)

| ID | Requirement |
|---|---|
| NFR-AVAIL-001 | 99.5% monthly availability target for the production environment |
| NFR-AVAIL-002 | Graceful degradation of non-critical integrations; queued notifications retried with backoff |
| NFR-AVAIL-003 | Defined maintenance windows and a documented release and rollback procedure |

### 4.4 Security (NFR-SEC)

| ID | Requirement |
|---|---|
| NFR-SEC-001 | RBAC with granular, school-configurable permissions enforced server-side on every request |
| NFR-SEC-002 | Multi-factor authentication (TOTP) support; secure password hashing (bcrypt or Argon2); account lockout after repeated failures |
| NFR-SEC-003 | HTTPS everywhere in production; encryption at rest for sensitive data; secrets never exposed in frontend code |
| NFR-SEC-004 | API rate limiting; CSRF, XSS, and SQL injection protection; validated and sandboxed file uploads |
| NFR-SEC-005 | Session expiration with configurable lifetime; login attempt monitoring and login history |
| NFR-SEC-006 | Financial transaction verification: monetary operations executed in database transactions with reconciliation support |

### 4.5 Privacy (NFR-PRIV)

| ID | Requirement |
|---|---|
| NFR-PRIV-001 | Restricted access to student medical records through field-level authorization |
| NFR-PRIV-002 | Parent-child relationship authorization: parents access only linked children; students access only their own records |
| NFR-PRIV-003 | Data retention policies, consent management, and privacy-compliant data export and deletion procedures |

### 4.6 Internationalization and RTL (NFR-I18N)

| ID | Requirement |
|---|---|
| NFR-I18N-001 | Full Arabic (RTL) and English (LTR) interfaces with automatic direction switching and persistent per-user language preference |
| NFR-I18N-002 | Bilingual database content fields (nameEn/nameAr); translated system messages, emails, and notifications |
| NFR-I18N-003 | Localized date, number, and currency formatting; Arabic-compatible fonts; bilingual search and correct mixed-language text handling |

### 4.7 Accessibility (NFR-A11Y)

| ID | Requirement |
|---|---|
| NFR-A11Y-001 | WCAG 2.1 AA target for color contrast, focus states, and form labeling |
| NFR-A11Y-002 | Complete keyboard navigation for core administrative and portal workflows |
| NFR-A11Y-003 | Semantic markup compatible with screen readers; accessible data tables and error messaging |

### 4.8 Browser and Device Support (NFR-COMPAT)

| ID | Requirement |
|---|---|
| NFR-COMPAT-001 | Latest two major versions of Chrome, Edge, Firefox, and Safari |
| NFR-COMPAT-002 | Responsive layouts for mobile, tablet, and desktop breakpoints |
| NFR-COMPAT-003 | Consistent RTL rendering across all supported browsers |

### 4.9 Auditability (NFR-AUDIT)

| ID | Requirement |
|---|---|
| NFR-AUDIT-001 | Immutable audit trail for critical create, update, delete, and permission-change actions |
| NFR-AUDIT-002 | Login history and failed attempt records retained and reviewable by administrators |
| NFR-AUDIT-003 | Financial transaction logs supporting verification, reconciliation, and historical academic record integrity |

### 4.10 Backup and Restore (NFR-BACKUP)

| ID | Requirement |
|---|---|
| NFR-BACKUP-001 | Automated daily encrypted database and file storage backups |
| NFR-BACKUP-002 | Documented restore procedures with recovery point objective of 24 hours or less and recovery time objective of 4 hours or less |
| NFR-BACKUP-003 | Periodic restore drills with signed verification checklists |

---

## 5. Language and Localization Requirements

Per the specification, Arabic and English must be supported throughout the entire application: dashboards, reports, notifications, certificates, documents, and web content.

### 5.1 Interface direction and switching

- Arabic RTL and English LTR layouts with automatic direction switching based on locale.
- Language selector available on public and authenticated surfaces; the choice persists per user.
- `dir` and `lang` attributes set correctly at the document and component level; mirrored layouts, icons, and progressions for RTL.

### 5.2 Bilingual database content

- Content-bearing entities carry paired fields following the `nameEn` / `nameAr` pattern (subjects, classes, fee types, announcement templates, document templates, and so on).
- Bilingual content is required at the API validation layer: records must not be created with a missing value in either language where the field is defined as bilingual.
- Search supports Arabic and English names, including correct mixed-language text handling within a single field.

### 5.3 Localized output

| Surface | Requirement |
|---|---|
| System messages | Translated validation errors, confirmations, and empty states in both languages |
| Emails | Translated email bodies and subjects per recipient language preference |
| SMS and WhatsApp | Bilingual message templates with per-recipient language selection |
| Reports | Bilingual PDF reports with localized dates, numbers, and currency |
| Certificates and documents | Bilingual certificates, ID cards, and official letters |
| Notifications | Localized in-app notification strings |

### 5.4 Calendar, numbers, and typography

- Localized date and number formatting per locale; currency formatted per school configuration.
- Hijri calendar support is an optional feature; the underlying date model stores both Gregorian dates and sufficient metadata to render Hijri when enabled.
- Recommended fonts: Arabic — Cairo, Tajawal, or IBM Plex Sans Arabic; English — Inter or Roboto. Fonts must render Arabic diacritics and Latin text correctly in mixed content.

### 5.5 Translation infrastructure

- All UI strings resolved through the i18n layer with `en` and `ar` dictionaries; no hard-coded user-facing strings.
- Missing translation keys fail loudly in development builds to prevent silent English-only regressions.
- RTL correctness is part of each module's definition of done (see DEVELOPMENT_ROADMAP.md).

---

## 6. Requirements Traceability Summary

| Module | FR prefix | Count | MVP | R1.1 | Future |
|---|---|---|---|---|---|
| 01 Public Website | FR-WEB | 7 | 5 | 2 | 0 |
| 02 Dashboard | FR-DASH | 7 | 4 | 3 | 0 |
| 03 SIS | FR-SIS | 12 | 7 | 5 | 0 |
| 04 Parent Portal | FR-PRN | 10 | 7 | 3 | 0 |
| 05 Teacher Management | FR-TM | 6 | 3 | 3 | 0 |
| 06 Academic Management | FR-ACAD | 10 | 7 | 3 | 0 |
| 07 LMS | FR-LMS | 10 | 3 | 6 | 1 |
| 08 Attendance | FR-ATT | 8 | 4 | 4 | 0 |
| 09 Examinations | FR-EXAM | 11 | 9 | 2 | 0 |
| 10 Grades and Report Cards | FR-GRADE | 9 | 5 | 4 | 0 |
| 11 Homework | FR-HW | 6 | 6 | 0 | 0 |
| 12 Finance | FR-FIN | 12 | 7 | 5 | 0 |
| 13 Library | FR-LIB | 5 | 0 | 5 | 0 |
| 14 Transportation | FR-TRANS | 6 | 0 | 5 | 1 |
| 15 HR and Payroll | FR-HR | 7 | 0 | 7 | 0 |
| 16 Communication | FR-COMM | 7 | 2 | 5 | 0 |
| 17 Calendar | FR-CAL | 5 | 0 | 5 | 0 |
| 18 Reports | FR-RPT | 7 | 1 | 6 | 0 |
| 19 Documents | FR-DOC | 6 | 0 | 5 | 1 |
| 20 System Administration | FR-SEC | 12 | 8 | 4 | 0 |
| **Total** | | **163** | **78** | **82** | **3** |

Notes:

- MVP priorities align with the specification's Release 1.0 scope; the phase in which an MVP item is implemented is recorded in DEVELOPMENT_ROADMAP.md and TASK_TRACKER.md (for example, the examinations engine is MVP priority and is implemented in Phase 6).
- Security requirements from the specification (RBAC, MFA, HTTPS, rate limiting, audit trails, backups, parent-child authorization, financial verification, privacy and retention) are covered by FR-SEC, NFR-SEC, NFR-PRIV, and NFR-AUDIT entries above.
- Success criteria verification mapping is maintained in PROJECT_PLAN.md Section 8.

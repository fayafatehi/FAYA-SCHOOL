# FAYA-Online-School — Project Plan

| Field | Value |
|---|---|
| Project | FAYA-Online-School — Bilingual School Management System and LMS |
| Document | PROJECT_PLAN.md |
| Version | 1.0 |
| Date | 2026-12-22 (Asia/Aden) |
| Maintained by | AI Agent (documentation task 2-a) |
| Status | Active |
| Companion documents | REQUIREMENTS.md, DEVELOPMENT_ROADMAP.md, TASK_TRACKER.md, ARCHITECTURE.md (architecture package, separately maintained) |

---

## 1. Project Overview and Vision

**FAYA-Online-School** is a complete bilingual School Management System (SMS) and Learning Management System (LMS), designed to manage the entire school operation digitally: student admission and enrollment, online classes, examinations, academic results, finance, parent communication, and graduation.

**Vision:** Build a centralized digital school ecosystem that connects school administrators, teachers, students, parents, and finance departments in one secure platform.

| Attribute | Value |
|---|---|
| Languages | Arabic (RTL) and English (LTR) throughout the entire application |
| Platforms | Web for desktop, tablet, and mobile; dedicated mobile apps planned after Release 1 |
| Users | Multi-role access with 14 defined roles and configurable permissions |
| Architecture | Cloud-ready modular monolith, multi-school and multi-branch from day one |
| Delivery | 10 development phases mapped onto a 32-week target schedule |

### 1.1 Guiding principles

- Multi-school and multi-branch platform design from the first release, even if the first customer is a single school.
- Real CRUD operations everywhere; no fake buttons and no mock data in production features.
- Arabic RTL correctness treated as a first-class requirement, not a late translation task.
- Security and auditability built into the architecture from the beginning.
- Modular monolith for Release 1, leaving room for future service separation.

---

## 2. Main Objectives

| ID | Objective |
|---|---|
| OBJ-01 | Digitize all school administration operations |
| OBJ-02 | Provide online and physical classroom management |
| OBJ-03 | Support distance learning and live lessons |
| OBJ-04 | Automate attendance, grading, and examinations |
| OBJ-05 | Provide parents with real-time student progress |
| OBJ-06 | Automate tuition fees, invoices, and payments |
| OBJ-07 | Provide bilingual Arabic and English experiences |
| OBJ-08 | Centralize school reports and analytics |
| OBJ-09 | Secure student, parent, teacher, and financial data |
| OBJ-10 | Support multiple branches and academic years |

---

## 3. Scope Summary — 20 Modules

The system comprises 20 modules. Phase numbers below refer to the 10 development phases defined in Section 5; the detailed mapping to the 32-week schedule and milestones M1-M10 is maintained in DEVELOPMENT_ROADMAP.md.

| # | Module | One-line scope | Phase mapping |
|---|---|---|---|
| 01 | Public Website and School Portal | Bilingual public site: home, programs, branches, news, events, galleries, online admission, contact, FAQ, SEO | 3, 4, 8 |
| 02 | Dashboard and Administration | Role-scoped KPI dashboards: students, staff, attendance, finance, admissions, alerts, exports | 3 |
| 03 | Student Information Management (SIS) | Registration, unique IDs, bilingual profiles, guardians, medical data, documents, enrollment lifecycle, audit | 3, 4 |
| 04 | Parent and Guardian Portal | Multi-child parent access: attendance, results, homework, fees, payments, requests, meetings | 3, 5 |
| 05 | Teacher Management | Teacher profiles, subject and class assignments, schedules, attendance, leave, materials, workload | 3, 4, 7 |
| 06 | Academic Management | Years, terms, levels, grades, classes, sections, subjects, timetables, calendars, grading configuration | 3, 4 |
| 07 | Online Learning and LMS | Courses, lessons, video, audio and document content, live classes, forums, progress and completion | 6 |
| 08 | Attendance Management | Daily, manual, and QR attendance; late and early tracking; approvals; notifications; summaries | 3, 4 |
| 09 | Examination and Assessment | Exam creation and scheduling, online and offline exams, question banks, randomization, auto grading | 6 |
| 10 | Grades and Report Cards | Grade capture, weighted grading, GPA, rankings, analytics, bilingual PDF report cards | 6 |
| 11 | Homework and Assignments | Assignment authoring, submissions, deadlines, late tracking, grading, feedback, reminders | 6 |
| 12 | Financial Management and Fees | Fee structures, invoices, payments, installments, discounts, expenses, gateways, parent payments | 3, 7 |
| 13 | Library Management | Book catalog with ISBN, inventory, borrowing, returns, overdue fines, reports | 7 |
| 14 | Transportation Management | Buses, drivers, routes, stops, student assignments, transport fees, transport attendance | 7 |
| 15 | HR and Payroll | Employees, departments, contracts, salaries, payroll, allowances, deductions, leaves, slips | 7 |
| 16 | Communication and Notifications | Messaging, announcements, email/SMS/WhatsApp/push, bilingual templates, reminders, history | 3, 8 |
| 17 | Calendar and Events | Academic and exam calendars, holidays, events, meetings, deadlines, reminders | 4, 8 |
| 18 | Reports and Business Intelligence | Standard and custom reports, exports to PDF, Excel, CSV, charts, branch comparison | 3, 6, 7 |
| 19 | Document and Certificate Management | ID cards, certificates, transcripts, letters, bilingual templates, QR verification, PDF generation | 6, 8 |
| 20 | System Administration and Security | Users, roles, MFA, sessions, audit logs, backups, monitoring, configuration, retention | 2, 3, 9 |

**MVP rule (from the specification):** do not attempt to implement all 20 modules before the first launch. Release 1.0 is limited to the MVP scope recorded in REQUIREMENTS.md; the remainder is scheduled to R1.1 or later releases.

### 3.1 Main application screens

| Interface | Main screens | Status (2026-12-22) |
|---|---|---|
| Public | Home, About, Admissions, Contact | Landing delivered; full admissions flow in Phase 4 |
| Admin | Dashboard, Students, Staff, Academic, Finance | Core delivered in Phase 3; finance completion in Phase 7 |
| Principal | Academic overview, performance, approvals | Role-scoped views via RBAC; performance analytics in Phase 6 |
| Teacher | Classes, Attendance, Lessons, Grades | Planned for Phase 5; basic attendance entry delivered |
| Student | My Courses, Homework, Exams, Results | Read-only foundation delivered; full portal in Phase 5 |
| Parent | Children, Attendance, Results, Payments | Read-only foundation delivered; full portal in Phase 5 |
| Accountant | Invoices, Payments, Expenses, Reports | Basic finance and CSV reports delivered; completion in Phase 7 |
| HR | Employees, Attendance, Payroll | Planned for Phase 7 |
| IT Admin | Users, Permissions, Security, Monitoring | Users, roles, and audit viewer delivered; monitoring in Phase 9 |

---

## 4. Technology Stack (Production Target)

| Component | Technology | Purpose |
|---|---|---|
| Frontend framework | Next.js (React) | Web applications for admin, teacher, student, parent, and public surfaces |
| Language | TypeScript | End-to-end type safety across frontend and backend |
| UI and styling | Tailwind CSS + shadcn/ui | Bilingual RTL/LTR component system, dark/light mode |
| Charts | Recharts | Dashboards and analytics visualizations |
| Backend API | NestJS REST + OpenAPI | Business logic, validation, and permission enforcement |
| ORM | Prisma | Type-safe data access, migrations, and seeds |
| Database | PostgreSQL | Primary relational store |
| Cache and queues | Redis | Caching, rate limiting, background job processing |
| Authentication | Secure JWT with TOTP MFA (Auth.js/OIDC compatible) | Sessions, RBAC enforcement, account lockout |
| File storage | S3-compatible object storage | Documents, media, certificates |
| Realtime | WebSockets | Live notifications and classroom presence |
| PDF | PDF generation service | Bilingual reports, report cards, certificates |
| Testing | Jest + Playwright | Unit, integration, and end-to-end testing |
| Containers | Docker | Reproducible build and deployment |
| Reverse proxy | Nginx | TLS termination and routing |
| CI/CD | GitHub Actions | Build, test, and deploy pipelines |
| Monitoring | Prometheus + Grafana | Metrics, dashboards, and alerting |

### 4.1 Preview environment adaptation

The current working build runs in a preview environment that is swap-ready with the production target. The adaptation is documented in ARCHITECTURE.md.

| Concern | Production target | Preview environment | Swap mechanism |
|---|---|---|---|
| API layer | NestJS REST controllers | Next.js route handlers implementing the same REST contract | Framework-agnostic service layer |
| Database | PostgreSQL | SQLite through the same Prisma schema | Single Prisma schema, per-environment datasource |
| Rate limiting | Redis-backed | In-memory rate limiter | Common rate-limit interface |

Requirements in REQUIREMENTS.md are written against behavior, not infrastructure, so they apply to both profiles unless explicitly stated otherwise. Phase 9 includes a stack-swap validation item before production deployment.

---

## 5. Development Methodology — 10 Phases

Development is incremental, following the 10 phases defined in the project specification. Current status as of 2026-12-22: Phases 1-3 are complete and running; Phases 4-10 have not started.

| Phase | Name | Primary focus | Milestone | Status |
|---|---|---|---|---|
| 1 | Requirements and architecture | SRS, architecture, ERD, backlog, MVP scope | M1 | Complete |
| 2 | Database and authentication | Prisma schema, migrations, seeds, JWT auth, RBAC, MFA | M3 (foundation) | Complete |
| 3 | Core administration | Bilingual dashboard shell and core admin modules, portal foundation, public site | M3 | Complete |
| 4 | Student and academic management | Full SIS, admissions, timetable, attendance completion | M4 | Not started |
| 5 | Teacher, student, and parent portals | Role portals with authorized parent-child access | M4-M5 | Not started |
| 6 | LMS and examinations | Courses, lessons, assignments, exams, question bank, grades, report cards | M5 | Not started |
| 7 | Finance and HR | Fees, invoices, payroll, library, transportation | M6 | Not started |
| 8 | Integrations and notifications | Email, SMS, WhatsApp, push, video platforms, payment gateways, PDF, QR | M7 | Not started |
| 9 | Testing and security | QA, performance, security assessment, UAT, release candidate | M8 | Not started |
| 10 | Production deployment | Deployment, data migration, training, go-live, support | M9-M10 | Not started |

The mapping between these development phases, the spec's 32-week schedule, and milestones M1-M10 is defined in DEVELOPMENT_ROADMAP.md, and the item-level checklist is maintained in TASK_TRACKER.md.

---

## 6. Development Team Requirements

| Position | Allocation | Primary responsibilities |
|---|---|---|
| Project Manager | 1 | Planning, milestone tracking, stakeholder communication, change control |
| Business Analyst | 1 | Requirements, school workflows, acceptance criteria, UAT coordination |
| UI/UX Designer | 1 | Design system, bilingual RTL/LTR screens, clickable prototypes |
| Frontend Developers | 2 | Next.js portals, dashboards, i18n and RTL implementation |
| Backend Developers | 2 | NestJS API, integrations, security, permissions |
| Database Engineer | 1 | Schema, migrations, query performance, backups |
| QA Engineer | 1 | Test plans, automation, RTL and permission testing |
| DevOps Engineer | 1 | CI/CD, Docker, monitoring, backup and restore |
| Technical Support | 1 | Ticketing, user support after go-live |
| **Total** | **11** | |

Per the specification, a smaller team can deliver the MVP, but the schedule may need to increase. AI-agent-assisted development is used for scaffolding, implementation, and test authoring to reduce load on limited roles.

---

## 7. Risk Register

| ID | Risk | Category | Likelihood | Impact | Mitigation |
|---|---|---|---|---|---|
| R-01 | Arabic RTL layout defects break usability in delivered modules | Product / i18n | Medium | High | RTL-first design tokens; per-module RTL review gate; automated visual checks in Playwright; Arabic-native reviewer sign-off |
| R-02 | Scope creep beyond the frozen MVP across 20 modules | Scope | High | High | MVP scope frozen per the specification; change control routes new requests to R1.1 or later; backlog grooming each milestone |
| R-03 | Legacy student and finance data migration errors | Data | Medium | High | Import templates with validation reports; dry-run imports during the pilot; record verification checklists in Phase 10 |
| R-04 | Payment gateway integration delays tied to school country and banking arrangements | Integration | Medium | High | Provider-agnostic payment adapter; manual bank transfer and cash registration available first; gateway activation decoupled from the core release |
| R-05 | External video platform APIs (Zoom, Teams, Meet, Jitsi) change or restrict access | Integration | Medium | Medium | Secure API adapters per provider; Jitsi self-hosted fallback; LMS remains usable with recorded content if live integration slips |
| R-06 | Performance degradation during concurrent online examinations | Performance | Medium | High | Load testing in Phase 9; auto-submission and queue design; caching; exam scheduling spread across sessions |
| R-07 | Unauthorized access to medical, financial, or personal data | Security | Medium | Critical | Field-level authorization for medical data; parent-child authorization checks; encryption at rest; audit logging; security assessment in Phase 9 |
| R-08 | Multi-tenant isolation defects expose data across schools or branches | Security | Low | Critical | Tenant scoping enforced at database and API layers; `school_id` scoping in every query path; automated isolation test suite |
| R-09 | Reduced team size extends the 32-week schedule | Delivery | Medium | Medium | MVP-first delivery order; AI-agent-assisted development; milestone reviews with scope renegotiation |
| R-10 | Low adoption by staff, parents, and students after go-live | Organizational | Medium | Medium | Bilingual training materials and manuals; pilot cohort in Phase 10; established support procedures; feedback loop with issue triage |

Note: divergence between the preview environment (SQLite, in-memory rate limiting, route handlers) and the production stack (PostgreSQL, Redis, NestJS) is managed as an explicit Phase 9 definition-of-done item: integration tests run against both environment profiles before deployment approval.

---

## 8. Success Criteria

Per the project specification, the project is considered ready for production when all of the following are verified:

| # | Criterion | Verification approach |
|---|---|---|
| 1 | All MVP modules work end-to-end | End-to-end test suite and UAT scenarios per module |
| 2 | Arabic and English interfaces work correctly | RTL/LTR visual regression tests and bilingual content review |
| 3 | All user roles have tested permissions | Permission matrix test suite covering all 14 roles |
| 4 | Parents can access only authorized children | Parent-child authorization tests across portal surfaces |
| 5 | Students can access their own academic records | Student scoping tests per enrollment |
| 6 | Teachers can manage assigned classes | Assignment-scoped access tests |
| 7 | Financial records are consistent and auditable | Transactional integrity checks, reconciliation reports, audit trail review |
| 8 | Backups can be restored successfully | Backup and restore drills with signed checklists |
| 9 | Critical security issues are resolved | Security assessment report with zero open critical findings |
| 10 | UAT has been approved | Signed UAT approval from school stakeholders |
| 11 | Production monitoring and support are operational | Monitoring alerts verified; support procedures documented and staffed |

---

## 9. Out of Scope for Release 1

### 9.1 Mobile applications (spec section 12)

Dedicated mobile applications are developed after the web platform is stable and are therefore excluded from Release 1:

- **FAYA Parent App:** attendance, grades, payments, notifications, teacher communication.
- **FAYA Student App:** courses, lessons, homework, examinations, results.
- **Technology:** React Native with Expo; Arabic and English; push notifications; secure login with biometric authentication where supported; downloadable materials and offline access to selected content.

### 9.2 Future advanced features (spec section 13)

The following are separate future releases and are not requirements for the initial launch:

| # | Feature |
|---|---|
| 1 | AI-powered student learning assistant |
| 2 | AI-generated quizzes |
| 3 | AI-assisted lesson planning |
| 4 | Intelligent student performance analytics |
| 5 | Early identification of academic difficulties |
| 6 | AI-powered educational recommendations |
| 7 | Voice-based Arabic learning assistant |
| 8 | Automated timetable optimization |
| 9 | Smart attendance analytics |
| 10 | Advanced parent engagement analytics |
| 11 | Gamification and achievement badges |
| 12 | Digital student portfolios |
| 13 | Learning recommendations based on performance |

### 9.3 Conditional deferrals

- GPS bus tracking and live bus tracking are integration-dependent ("where supported") and deferred until a provider is contracted.
- Digital signatures on certificates are applied only "where legally supported"; Release 1 ships QR-code verification instead.
- Microservices decomposition: Release 1 is a modular monolith by recommendation; service separation is a future architectural exercise.

---

## 10. Final Project Deliverables

The complete delivery includes the following artifacts, mapped to the phases that produce them:

| # | Deliverable | Produced in |
|---|---|---|
| 1 | Complete source code | Phases 2-10 |
| 2 | Frontend application | Phases 3-8 |
| 3 | Backend API | Phases 2-8 |
| 4 | Database schema and migrations | Phase 2 |
| 5 | API documentation | Phases 3-8 (continuous) |
| 6 | Arabic and English translations | Phases 3-8 (continuous) |
| 7 | Responsive user interfaces | Phases 3-8 |
| 8 | Admin dashboard | Phase 3 |
| 9 | Teacher portal | Phase 5 |
| 10 | Student portal | Phase 5 |
| 11 | Parent portal | Phases 3, 5 |
| 12 | Finance portal | Phases 3, 7 |
| 13 | Automated testing suite | Phases 3, 9 |
| 14 | Docker configuration | Phase 10 |
| 15 | Production deployment scripts | Phase 10 |
| 16 | Database backup and restoration procedures | Phases 9-10 |
| 17 | Security documentation | Phase 9 |
| 18 | Technical documentation | Phases 1-3 (continuous) |
| 19 | User manuals | Phase 10 |
| 20 | Training materials | Phase 10 |
| 21 | Maintenance and support documentation | Phase 10 |
| 22 | Release notes and version history | Continuous |

---

## 11. Development Quality Rules

The following rules from the specification bind every implementation phase and are reflected in each phase's definition of done:

- Do not create fake or nonfunctional buttons.
- Do not use mock data in production features.
- Implement real CRUD operations.
- Validate every API request.
- Implement proper loading, error, and empty states.
- Use reusable components.
- Maintain clean architecture.
- Write migrations and seed scripts.
- Document all APIs.
- Add automated tests.
- Never expose secrets in frontend code.
- Ensure Arabic RTL works correctly.
- Maintain a README and CHANGELOG.

---

## 12. Related Documentation

| Document | Content | Status |
|---|---|---|
| PROJECT_PLAN.md | This document: objectives, scope, stack, methodology, risks, criteria | Current, v1.0 |
| REQUIREMENTS.md | Roles, functional and non-functional requirements, language requirements | Current, v1.0 |
| DEVELOPMENT_ROADMAP.md | 10 phases, 32-week schedule mapping, milestones, delivery snapshot | Current, v1.0 |
| TASK_TRACKER.md | Item-level checklist by phase and module with owner and status | Current, v1.0 |
| ARCHITECTURE.md | System architecture, environment profiles, swap strategy | Separately maintained |
| DATABASE_SCHEMA.md, API_DOCUMENTATION.md, SECURITY.md, DEPLOYMENT.md, USER_MANUAL.md, CHANGELOG.md | Planned per the specification's project management list | To be produced in later phases |

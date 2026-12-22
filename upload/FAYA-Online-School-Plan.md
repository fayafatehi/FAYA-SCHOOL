
# FAYA-Online-School — Complete End-to-End Project Plan

**Full-stack project · Arabic + English · End-to-end roadmap**

**FAYA-Online-School** will be a complete bilingual School Management System (SMS) and Learning Management System (LMS), designed to manage the entire school operation digitally, from student admission and enrollment to online classes, examinations, academic results, finance, parent communication, and graduation.

The platform should support Arabic and English throughout the entire application, including dashboards, reports, notifications, certificates, documents, and mobile interfaces.

Below is the proposed product specification and implementation roadmap, suitable for handing over to a full-stack development team or an AI coding agent.

## Contents

- [1. Project Overview](#1-project-overview)
- [2. User Roles and Permissions](#2-user-roles-and-permissions)
- [3. Complete System Modules and Features](#3-complete-system-modules-and-features)
- [4. Arabic and English Language Support](#4-arabic-and-english-language-support)
- [5. Recommended Technology Stack](#5-recommended-technology-stack)
- [6. Suggested Database Architecture](#6-suggested-database-architecture)
- [7. Main Application Screens](#7-main-application-screens)
- [8. End-to-End Project Development Roadmap](#8-end-to-end-project-development-roadmap)
- [9. Project Milestones](#9-project-milestones)
- [10. Security and Compliance Requirements](#10-security-and-compliance-requirements)
- [11. Infrastructure and Deployment Architecture](#11-infrastructure-and-deployment-architecture)
- [12. Mobile Application Roadmap](#12-mobile-application-roadmap)
- [13. Future Advanced Features](#13-future-advanced-features)
- [14. Recommended MVP Scope](#14-recommended-mvp-scope)
- [15. Development Team Requirements](#15-development-team-requirements)
- [16. Final Project Deliverables](#16-final-project-deliverables)
- [17. Recommended Implementation Instructions for AI Development Agent](#17-recommended-implementation-instructions-for-ai-development-agent)
- [18. Project Success Criteria](#18-project-success-criteria)

## 1. Project Overview

**FAYA-Online-School** — Smart Bilingual School Management & E-Learning Platform

> **Vision:** Build a centralized digital school ecosystem that connects school administrators, teachers, students, parents, and finance departments in one secure platform.

| Languages | Platforms | Users | Architecture |
|---|---|---|---|
| Arabic / English | Web / Mobile / Tablet | Multi-role access | Cloud-ready |

### Main objectives

1. Digitize all school administration operations.
2. Provide online and physical classroom management.
3. Support distance learning and live lessons.
4. Automate attendance, grading, and examinations.
5. Provide parents with real-time student progress.
6. Automate tuition fees, invoices, and payments.
7. Provide bilingual Arabic and English experiences.
8. Centralize school reports and analytics.
9. Secure student, parent, teacher, and financial data.
10. Support multiple branches and academic years.

## 2. User Roles and Permissions

The platform must implement Role-Based Access Control (RBAC), with granular permissions.

| Role | Main responsibilities |
|---|---|
| Super Administrator | Full platform management |
| School Administrator | School configuration and operations |
| Principal | Academic and administrative supervision |
| Vice Principal | Daily school operations |
| Academic Manager | Curriculum and academic management |
| Teacher | Classes, lessons, attendance, grading |
| Student | Courses, homework, exams, results |
| Parent / Guardian | Children, attendance, payments, reports |
| Accountant | Fees, invoices, expenses, financial reports |
| Admission Officer | Applications and enrollment |
| Librarian | Books and library operations |
| HR Manager | Staff and payroll |
| IT Support | Technical support and system monitoring |
| Guest | Public website and admission information |

> **Important:** A user may have more than one role, and permissions must be configurable by the school.

## 3. Complete System Modules and Features

### Module 01 — Public Website and School Portal

- Public school homepage.
- About the school.
- Mission and vision.
- Academic programs.
- School branches and campuses.
- Academic calendar.
- News and announcements.
- Events and activities.
- Photo and video galleries.
- Online admission application.
- Admission requirements.
- Contact forms.
- Frequently asked questions.
- Downloadable school documents.
- Arabic and English website content.
- SEO management.
- Online application tracking.

### Module 02 — Dashboard and Administration

- Centralized administration dashboard.
- Total students.
- Total teachers and employees.
- Active academic year.
- Classes and sections.
- Attendance statistics.
- Examination statistics.
- Financial statistics.
- Pending admission applications.
- Pending payments.
- Upcoming examinations.
- Upcoming events.
- Recent activities.
- System alerts.
- Custom dashboard widgets.
- Branch-level dashboards.
- Export reports to PDF and Excel.

### Module 03 — Student Information Management (SIS)

- Student registration.
- Unique student ID.
- Student profile.
- Personal information.
- Arabic and English names.
- Student photograph.
- Date of birth.
- Gender.
- Nationality.
- Address and contact details.
- Parent and guardian information.
- Emergency contacts.
- Medical information with restricted access.
- Previous academic history.
- Enrollment records.
- Class assignment.
- Student promotion.
- Student transfer.
- Student withdrawal.
- Student documents.
- Student status tracking.
- Student disciplinary records.
- Student certificates.
- Student history and audit trail.

### Module 04 — Parent and Guardian Portal

- Parent dashboard.
- Multiple children under one account.
- Student attendance.
- Academic results.
- Homework tracking.
- Teacher communication.
- School announcements.
- Examination schedules.
- Fee statements.
- Online payments.
- Payment receipts.
- Downloadable reports.
- Permission requests.
- Absence notifications.
- Meeting requests.
- Parent-teacher appointments.
- Student progress monitoring.
- Emergency announcements.

### Module 05 — Teacher Management

- Teacher profiles.
- Employee ID.
- Qualifications.
- Employment details.
- Subject assignments.
- Class assignments.
- Teaching schedules.
- Teacher attendance.
- Leave management.
- Payroll integration.
- Teacher performance.
- Digital teaching materials.
- Lesson planning.
- Teacher announcements.
- Teacher workload reports.

### Module 06 — Academic Management

- Academic years.
- Academic terms and semesters.
- Education levels.
- Grades.
- Classes.
- Sections.
- Subjects.
- Curriculum management.
- Subject allocation.
- Course management.
- Class schedules.
- Teacher assignments.
- Student promotion.
- Academic calendars.
- Academic policies.
- Grading systems.
- Assessment weights.
- Academic transcripts.

### Module 07 — Online Learning and LMS

- Online courses.
- Course categories.
- Digital lessons.
- Video lessons.
- Live virtual classes.
- Recorded lessons.
- Learning materials.
- PDF and document uploads.
- Audio lessons.
- Interactive learning content.
- Lesson progress tracking.
- Course completion tracking.
- Discussion forums.
- Student questions.
- Teacher feedback.
- Course assignments.
- Online learning activities.
- Learning certificates.

**Live classroom integrations:**

- Zoom.
- Microsoft Teams.
- Google Meet.
- Jitsi Meet.

The platform should use integrations through secure APIs rather than attempting to recreate all video-conferencing infrastructure.

### Module 08 — Attendance Management

- Daily student attendance.
- Teacher attendance.
- Employee attendance.
- Class-based attendance.
- Manual attendance.
- QR-code attendance.
- Check-in and check-out.
- Late arrival tracking.
- Early departure tracking.
- Absence reasons.
- Absence approval.
- Parent notifications.
- Attendance reports.
- Monthly attendance summaries.
- Attendance percentage calculations.

### Module 09 — Examination and Assessment

- Examination creation.
- Examination schedules.
- Online examinations.
- Offline examination records.
- Multiple-choice questions.
- True or false.
- Short answers.
- Long answers.
- Essay questions.
- Matching questions.
- Question banks.
- Randomized questions.
- Randomized answers.
- Examination duration.
- Automatic submission.
- Automatic grading.
- Manual grading.
- Examination security controls.
- Result publication.
- Re-examination management.
- Examination analytics.

### Module 10 — Grades and Report Cards

- Assignment grades.
- Quiz grades.
- Midterm results.
- Final examination results.
- Practical assessments.
- Participation scores.
- Weighted grading.
- GPA calculations where applicable.
- Class rankings with configurable privacy.
- Subject performance.
- Academic performance analytics.
- Digital report cards.
- PDF report generation.
- Parent result notifications.
- Teacher comments.
- Academic promotion recommendations.

### Module 11 — Homework and Assignments

- Create assignments.
- Upload attachments.
- Assign homework to classes.
- Submission deadlines.
- Online assignment submission.
- File uploads.
- Text submissions.
- Late submission tracking.
- Teacher grading.
- Teacher feedback.
- Assignment resubmission.
- Homework reminders.
- Assignment completion reports.

### Module 12 — Financial Management and Fees

- Tuition fee management.
- Admission fees.
- Registration fees.
- Transportation fees.
- Books and supplies fees.
- Additional service fees.
- Fee structures.
- Student invoices.
- Payment collection.
- Partial payments.
- Installment plans.
- Discounts.
- Scholarships.
- Financial penalties.
- Outstanding balances.
- Payment receipts.
- Refund management.
- Expense management.
- Daily cash collection.
- Financial reporting.
- Parent payment portal.

**Payment gateway integration:**

- Bank payment gateways.
- Local payment providers.
- Online card payments.
- Manual bank transfers.
- Cash payment registration.

Payment providers should be configurable according to the school's country and banking arrangements.

### Module 13 — Library Management

- Book registration.
- ISBN management.
- Book categories.
- Authors and publishers.
- Book inventory.
- Book borrowing.
- Book returns.
- Due dates.
- Overdue notifications.
- Lost and damaged books.
- Library fines.
- Student borrowing history.
- Library reports.

### Module 14 — Transportation Management

- School buses.
- Drivers.
- Bus assistants.
- Vehicle records.
- Student bus assignments.
- Routes.
- Bus stops.
- Transportation fees.
- Transportation attendance.
- Parent transportation notifications.
- GPS integration.
- Bus tracking where supported.

### Module 15 — HR and Payroll

- Employee records.
- Teacher and staff profiles.
- Departments.
- Job positions.
- Employment contracts.
- Salary structures.
- Payroll processing.
- Allowances.
- Deductions.
- Employee attendance.
- Leave applications.
- Leave approvals.
- Performance reviews.
- Employee documents.
- Payroll reports.
- Salary slips.

### Module 16 — Communication and Notifications

- Internal messaging.
- Teacher-parent communication.
- Student-teacher communication.
- School announcements.
- Email notifications.
- SMS notifications.
- Push notifications.
- WhatsApp Business integration.
- Automated reminders.
- Emergency notifications.
- Notification templates.
- Arabic and English messages.
- Notification history.

### Module 17 — Calendar and Events

- Academic calendar.
- Examination calendar.
- School holidays.
- School events.
- Parent meetings.
- Teacher meetings.
- Assignment deadlines.
- Class schedules.
- Event registration.
- Calendar reminders.

### Module 18 — Reports and Business Intelligence

- Student reports.
- Attendance reports.
- Academic reports.
- Examination reports.
- Financial reports.
- Teacher reports.
- HR reports.
- Admission reports.
- Class performance reports.
- Subject performance reports.
- Branch comparison.
- Student retention analysis.
- Revenue and outstanding fees.
- Custom report builder.
- Export PDF, Excel, and CSV.
- Interactive charts and dashboards.

### Module 19 — Document and Certificate Management

- Student ID cards.
- Teacher ID cards.
- Enrollment certificates.
- Attendance certificates.
- Graduation certificates.
- Academic transcripts.
- Transfer certificates.
- Fee receipts.
- Official school letters.
- Document templates.
- QR-code verification.
- PDF generation.
- Digital signatures where legally supported.

### Module 20 — System Administration and Security

- User management.
- Role and permission management.
- Multi-factor authentication.
- Password policies.
- Session management.
- Login history.
- Audit logs.
- IP restrictions.
- Access control.
- Data encryption.
- Database backups.
- Backup restoration.
- API management.
- Integration management.
- System configuration.
- Error monitoring.
- Performance monitoring.
- Security alerts.
- Data retention policies.
- Privacy and consent management.

## 4. Arabic and English Language Support

**العربية (RTL):** دعم كامل للغة العربية، واتجاه الكتابة من اليمين إلى اليسار.

**English (LTR):** Full English interface with left-to-right layout.

### Technical requirements

- Arabic and English interface.
- RTL and LTR automatic switching.
- Language selector.
- User-specific language preference.
- Arabic and English database content.
- Translated system messages.
- Translated emails.
- Translated notifications.
- Bilingual PDF reports.
- Arabic-compatible fonts.
- Bilingual certificates.
- Localized date and number formatting.
- Hijri calendar support as an optional feature.
- Search supporting Arabic and English names.
- Correct mixed-language text handling.

**Recommended font families:** Arabic — Cairo, Tajawal, IBM Plex Sans Arabic. English — Inter, Roboto.

## 5. Recommended Technology Stack

A modern, scalable architecture is recommended.
```
Frontend apps (Admin / Teacher / Student / Parent): Next.js + TypeScript + Tailwind CSS
                        |
Backend API: NestJS + REST (authentication, business logic, permissions)
                        |
PostgreSQL | Redis (cache, queues) | Object storage (files, videos) | Video services
                        |
Infrastructure: Docker + Nginx + CI/CD + Monitoring + Backup
```

| Component | Recommended technology |
|---|---|
| Frontend | Next.js |
| Programming language | TypeScript |
| UI | Tailwind CSS + shadcn/ui |
| Backend | NestJS |
| Database | PostgreSQL |
| ORM | Prisma |
| Cache | Redis |
| Authentication | Auth.js or secure JWT/OIDC |
| File storage | S3-compatible storage |
| Realtime | WebSockets |
| API | REST + OpenAPI |
| Charts | Recharts |
| PDF | PDF generation service |
| Testing | Jest + Playwright |
| Containers | Docker |
| Reverse proxy | Nginx |
| CI/CD | GitHub Actions |
| Monitoring | Prometheus + Grafana |

## 6. Suggested Database Architecture

The database must be designed to support multiple schools, branches, and academic years.

| Database domain | Main tables |
|---|---|
| Identity | users, roles, permissions, user_roles |
| Organization | schools, branches, departments |
| Students | students, guardians, enrollments |
| Employees | employees, teachers, contracts |
| Academic | academic_years, terms, grades, classes |
| Curriculum | subjects, courses, course_materials |
| Learning | lessons, assignments, submissions |
| Attendance | attendance_records, attendance_sessions |
| Examination | exams, questions, answers, exam_results |
| Grades | assessments, grade_records, report_cards |
| Finance | fee_types, invoices, payments, expenses |
| Communication | messages, notifications, announcements |
| Library | books, copies, borrowings |
| Transport | vehicles, drivers, routes, assignments |
| HR | payroll, salaries, leaves |
| Security | audit_logs, sessions, login_attempts |
| Configuration | settings, translations, templates |

### Design principles

- Use UUID primary keys where appropriate.
- Enforce foreign key constraints.
- Add indexes to frequently queried columns.
- Separate school data using `school_id`.
- Maintain historical academic records.
- Use soft deletion where appropriate.
- Use database transactions for financial operations.
- Store audit history for critical changes.
- Apply tenant isolation at the database and API levels.

## 7. Main Application Screens

| Interface | Main screens |
|---|---|
| Public | Home, About, Admissions, Contact |
| Admin | Dashboard, Students, Staff, Academic, Finance |
| Principal | Academic overview, performance, approvals |
| Teacher | Classes, Attendance, Lessons, Grades |
| Student | My Courses, Homework, Exams, Results |
| Parent | Children, Attendance, Results, Payments |
| Accountant | Invoices, Payments, Expenses, Reports |
| HR | Employees, Attendance, Payroll |
| IT Admin | Users, Permissions, Security, Monitoring |

## 8. End-to-End Project Development Roadmap

Suggested delivery schedule: **32 weeks**, subject to team size, integrations, and scope.

| Phase | Weeks | Timeline |
|---|---|---|
| 01 Discovery and Planning | 1–2 | `██······························` |
| 02 UI/UX and Design | 3–5 | `··███···························` |
| 03 Infrastructure and Core Development | 6–10 | `·····█████······················` |
| 04 Student and Academic Management | 11–14 | `··········████··················` |
| 05 LMS and Online Education | 15–18 | `··············████··············` |
| 06 Financial and Administrative Operations | 19–21 | `··················███···········` |
| 07 Integrations and Automation | 22–23 | `·····················██·········` |
| 08 Quality Assurance and Security | 24–26 | `·······················███······` |
| 09 Production Deployment | 27–28 | `··························██····` |
| 10 Training and Go-Live | 29–32 | `····························████` |

### Phase 01 — Discovery and Planning
**Weeks 1–2**

**Tasks:**

- Define project requirements.
- Identify user roles.
- Define school workflows.
- Define functional requirements.
- Define non-functional requirements.
- Define Arabic and English support.
- Prepare system architecture.
- Prepare database ERD.
- Prepare technical documentation.
- Define MVP scope.
- Create development backlog.

**Deliverables:**

- Software Requirements Specification (SRS).
- Project charter.
- System architecture.
- Database ERD.
- Project backlog.

### Phase 02 — UI/UX and Design
**Weeks 3–5**

**Tasks:**

- Design brand identity.
- Create FAYA logo.
- Create design system.
- Design admin dashboard.
- Design teacher portal.
- Design student portal.
- Design parent portal.
- Design finance screens.
- Design Arabic RTL interface.
- Design English LTR interface.
- Create responsive mobile layouts.
- Prepare clickable prototype.

**Deliverables:**

- Figma designs.
- UI component library.
- Arabic and English design system.
- Approved application prototypes.

### Phase 03 — Infrastructure and Core Development
**Weeks 6–10**

**Tasks:**

- Configure Git repository.
- Configure development environments.
- Build Next.js frontend.
- Build NestJS backend.
- Configure PostgreSQL.
- Configure Prisma ORM.
- Implement authentication.
- Implement RBAC.
- Implement school and branch management.
- Implement user management.
- Implement audit logging.
- Implement localization.
- Implement file storage.
- Configure Docker.

**Deliverables:**

- Working application foundation.
- Authentication.
- Permissions.
- Multi-school structure.
- Core database.

### Phase 04 — Student and Academic Management
**Weeks 11–14**

**Tasks:**

- Student registration.
- Admission management.
- Student profiles.
- Parent management.
- Teacher management.
- Academic year management.
- Class and section management.
- Subject management.
- Teacher assignments.
- Timetable management.
- Attendance management.

**Deliverables:**

- Complete SIS.
- Academic administration.
- Student and teacher portals.

### Phase 05 — LMS and Online Education
**Weeks 15–18**

**Tasks:**

- Course management.
- Lesson management.
- Video content.
- Online classroom integration.
- Homework management.
- Assignment submissions.
- Examination system.
- Question bank.
- Automatic grading.
- Result management.
- Report cards.

**Deliverables:**

- Complete LMS.
- Online examinations.
- Digital academic reporting.

### Phase 06 — Financial and Administrative Operations
**Weeks 19–21**

**Tasks:**

- Fee structures.
- Student invoices.
- Payment collection.
- Partial payments.
- Scholarships and discounts.
- Financial receipts.
- Expense management.
- Finance dashboard.
- Financial reports.
- HR management.
- Payroll.
- Library.
- Transportation.

**Deliverables:**

- Financial management system.
- Administrative management modules.

### Phase 07 — Integrations and Automation
**Weeks 22–23**

**Tasks:**

- Email integration.
- SMS integration.
- WhatsApp integration.
- Push notifications.
- Video classroom integrations.
- Payment gateway integrations.
- PDF generation.
- QR-code certificates.
- Calendar integration.
- Automated reminders.

**Deliverables:**

- Integrated notification system.
- External service connections.
- Automated workflows.

### Phase 08 — Quality Assurance and Security
**Weeks 24–26**

**Tasks:**

- Unit testing.
- Integration testing.
- API testing.
- End-to-end testing.
- Arabic RTL testing.
- English LTR testing.
- Browser compatibility testing.
- Mobile responsiveness testing.
- Permission testing.
- Multi-tenant isolation testing.
- Performance testing.
- Backup and restore testing.
- Security assessment.
- User Acceptance Testing (UAT).

**Deliverables:**

- QA report.
- Security assessment report.
- UAT approval.
- Release candidate.

### Phase 09 — Production Deployment
**Weeks 27–28**

**Tasks:**

- Prepare production infrastructure.
- Configure production database.
- Configure SSL certificates.
- Configure domain and DNS.
- Configure reverse proxy.
- Deploy Docker services.
- Configure backups.
- Configure monitoring.
- Configure logging.
- Configure alerts.
- Perform production smoke testing.

**Deliverables:**

- Production environment.
- Live application.
- Deployment documentation.
- Operational runbooks.

### Phase 10 — Training and Go-Live
**Weeks 29–32**

**Tasks:**

- Train administrators.
- Train teachers.
- Train finance staff.
- Train parents.
- Train students.
- Import existing school data.
- Verify student records.
- Verify financial records.
- Perform pilot launch.
- Collect feedback.
- Resolve critical issues.
- Launch all users.
- Establish support procedures.

**Deliverables:**

- Training documentation.
- User manuals.
- Production launch.
- Support and maintenance plan.

## 9. Project Milestones

| Milestone | Target |
|---|---|
| M1 — Requirements approved | Week 2 |
| M2 — UI/UX approved | Week 5 |
| M3 — Core platform ready | Week 10 |
| M4 — SIS and academics ready | Week 14 |
| M5 — LMS ready | Week 18 |
| M6 — Finance ready | Week 21 |
| M7 — Integrations ready | Week 23 |
| M8 — QA/UAT approved | Week 26 |
| M9 — Production deployed | Week 28 |
| M10 — Full go-live | Week 32 |

## 10. Security and Compliance Requirements

Security must be part of the architecture from the beginning.

- Role-Based Access Control.
- Multi-Factor Authentication.
- Secure password hashing.
- HTTPS everywhere.
- Encryption at rest for sensitive data.
- Secure file uploads.
- API rate limiting.
- CSRF and XSS protection.
- SQL injection protection.
- Session expiration.
- Login attempt monitoring.
- Audit trails.
- Data backup and recovery.
- Database isolation between schools.
- Restricted access to medical records.
- Parent-child relationship authorization.
- Financial transaction verification.
- Data privacy and retention policies.
- Security vulnerability assessments.

## 11. Infrastructure and Deployment Architecture

| Component | Purpose |
|---|---|
| Web server | Nginx |
| Frontend | Next.js |
| Backend | NestJS |
| Database | PostgreSQL |
| Cache | Redis |
| Storage | S3-compatible storage |
| Background workers | Queue processing |
| Monitoring | Prometheus and Grafana |
| Logging | Centralized log management |
| Backup | Automated database and file backup |
| Security | WAF, TLS, access controls |

**Deployment options:**

1. Cloud hosting.
2. Private virtual infrastructure.
3. Hybrid hosting.
4. On-premises school data center.

For the first release, a modular monolith is recommended rather than starting with microservices. It simplifies development, deployment, and maintenance while leaving room for future service separation.

## 12. Mobile Application Roadmap

After the web platform is stable, develop dedicated mobile applications.

**FAYA Parent App**

- Attendance.
- Grades.
- Payments.
- Notifications.
- Teacher communication.

**FAYA Student App**

- Courses.
- Lessons.
- Homework.
- Examinations.
- Results.

**Recommended technology:** React Native with Expo.

**Mobile features:**

- Arabic and English.
- Push notifications.
- Secure login.
- Biometric authentication where supported.
- Downloadable learning materials.
- Online lesson access.
- Assignment submission.
- Offline access to selected materials.
- Parent and student profiles.

## 13. Future Advanced Features

These should be separate future releases rather than requirements for the initial launch.

- AI-powered student learning assistant.
- AI-generated quizzes.
- AI-assisted lesson planning.
- Intelligent student performance analytics.
- Early identification of academic difficulties.
- AI-powered educational recommendations.
- Voice-based Arabic learning assistant.
- Automated timetable optimization.
- Smart attendance analytics.
- Advanced parent engagement analytics.
- Gamification and achievement badges.
- Digital student portfolios.
- Learning recommendations based on performance.

## 14. Recommended MVP Scope

> Do not attempt to implement all 20 modules before the first launch.

### FAYA MVP — Release 1.0 (initial production release)

- [ ] Arabic and English interface with RTL/LTR
- [ ] Authentication and user permissions
- [ ] Admin dashboard
- [ ] Student registration and profiles
- [ ] Parent and teacher management
- [ ] Academic years, classes and subjects
- [ ] Attendance management
- [ ] Timetable management
- [ ] Homework and assignments
- [ ] Online learning materials
- [ ] Examinations and grades
- [ ] Student and parent portals
- [ ] Basic fee and payment management
- [ ] Notifications and announcements
- [ ] PDF report cards
- [ ] Audit logs and automated backups

## 15. Development Team Requirements

| Position | Suggested allocation |
|---|---|
| Project Manager | 1 |
| Business Analyst | 1 |
| UI/UX Designer | 1 |
| Frontend Developers | 2 |
| Backend Developers | 2 |
| Database Engineer | 1 |
| QA Engineer | 1 |
| DevOps Engineer | 1 |
| Technical Support | 1 |

A smaller team can deliver the MVP, but the schedule may need to increase.

## 16. Final Project Deliverables

1. Complete source code.
2. Frontend application.
3. Backend API.
4. Database schema and migrations.
5. API documentation.
6. Arabic and English translations.
7. Responsive user interfaces.
8. Admin dashboard.
9. Teacher portal.
10. Student portal.
11. Parent portal.
12. Finance portal.
13. Automated testing suite.
14. Docker configuration.
15. Production deployment scripts.
16. Database backup and restoration procedures.
17. Security documentation.
18. Technical documentation.
19. User manuals.
20. Training materials.
21. Maintenance and support documentation.
22. Release notes and version history.

## 17. Recommended Implementation Instructions for AI Development Agent

The following prompt can be used with a full-stack development agent such as Z.ai GLM.

### FAYA-Online-School — Full-Stack Development Master Prompt

Act as a Senior Full-Stack Software Architect, UI/UX Designer, Database Engineer, DevOps Engineer, and QA Engineer.

Your task is to design and develop a production-ready bilingual School Management and Online Learning Platform named **FAYA-Online-School**.

#### 1. Technology Stack

- Frontend: Next.js, TypeScript, Tailwind CSS.
- UI: shadcn/ui.
- Backend: NestJS.
- Database: PostgreSQL.
- ORM: Prisma.
- Cache: Redis.
- Authentication: Secure authentication with RBAC and MFA support.
- API: REST API with OpenAPI documentation.
- Storage: S3-compatible object storage.
- Realtime: WebSockets.
- Deployment: Docker and Nginx.
- Testing: Jest and Playwright.

#### 2. Language Requirements

Implement complete Arabic and English support.

- Arabic RTL.
- English LTR.
- Language switching.
- Localized messages and notifications.
- Bilingual reports and certificates.
- Arabic and English database content.
- Responsive layouts.

#### 3. User Roles

Implement:

- Super Administrator.
- School Administrator.
- Principal.
- Academic Manager.
- Teacher.
- Student.
- Parent/Guardian.
- Accountant.
- Admission Officer.
- HR Manager.
- Librarian.
- IT Support.

Implement granular role and permission management.

#### 4. Main Modules

Develop:

1. Public School Website.
2. Administration Dashboard.
3. Student Information System.
4. Parent Portal.
5. Teacher Portal.
6. Academic Management.
7. Online Learning Management System.
8. Attendance Management.
9. Examination Management.
10. Grades and Report Cards.
11. Homework and Assignments.
12. Financial Management.
13. Library Management.
14. Transportation Management.
15. HR and Payroll.
16. Notifications and Communication.
17. Calendar and Events.
18. Reports and Analytics.
19. Document and Certificate Management.
20. Security and System Administration.

#### 5. Database Requirements

Design a normalized PostgreSQL database with proper relationships, indexes, constraints, and migrations.

Support multiple schools, branches, academic years, classes, teachers, students, and parents.

Use secure tenant isolation and maintain historical academic and financial records.

#### 6. Security

Implement:

- RBAC.
- MFA support.
- Secure password hashing.
- HTTPS.
- API validation.
- Rate limiting.
- Audit logging.
- Secure file uploads.
- Data encryption.
- Automated backups.
- Parent-child authorization.
- Financial transaction validation.

#### 7. UI/UX Requirements

Build a modern professional school management interface. Include:

- Responsive dashboard.
- Sidebar navigation.
- Header navigation.
- Statistics cards.
- Data tables.
- Search and filters.
- Pagination.
- Charts.
- Forms and validation.
- Notifications.
- Dark/light mode.
- Arabic and English themes.

#### 8. Development Methodology

Develop the application incrementally.

- Phase 1: Requirements and architecture.
- Phase 2: Database and authentication.
- Phase 3: Core administration.
- Phase 4: Student and academic management.
- Phase 5: Teacher, student, and parent portals.
- Phase 6: LMS and examinations.
- Phase 7: Finance and HR.
- Phase 8: Integrations and notifications.
- Phase 9: Testing and security.
- Phase 10: Production deployment.

#### 9. Development Rules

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

#### 10. Project Management

Create:

- PROJECT_PLAN.md
- REQUIREMENTS.md
- ARCHITECTURE.md
- DATABASE_SCHEMA.md
- API_DOCUMENTATION.md
- DEVELOPMENT_ROADMAP.md
- TASK_TRACKER.md
- SECURITY.md
- DEPLOYMENT.md
- USER_MANUAL.md
- CHANGELOG.md

Maintain a task checklist and update it after each implementation milestone.

#### 11. First Execution Task

Start by analyzing the requirements and producing:

1. Complete system architecture.
2. Database ERD.
3. Project directory structure.
4. API module structure.
5. Authentication and RBAC design.
6. UI/UX page structure.
7. Detailed development task breakdown.
8. MVP implementation plan.

Then implement the project phase by phase. Do not attempt to build the entire application in one unstructured operation.

The final goal is a secure, scalable, maintainable, bilingual, production-ready school management and online learning platform.

**Project Name: FAYA-Online-School**

## 18. Project Success Criteria

The project should be considered ready for production when:

- All MVP modules work end-to-end.
- Arabic and English interfaces work correctly.
- All user roles have tested permissions.
- Parents can access only authorized children.
- Students can access their own academic records.
- Teachers can manage assigned classes.
- Financial records are consistent and auditable.
- Backups can be restored successfully.
- Critical security issues are resolved.
- UAT has been approved.
- Production monitoring and support are operational.

> **Recommendation:** Build FAYA-Online-School as a multi-school platform from day one, even if the first customer is a single school. This avoids major architectural changes when expanding to additional schools and branches.

The most important next step is to convert this specification into a complete development package containing the detailed task backlog, database ERD, API specifications, and implementation-ready project structure.
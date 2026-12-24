# FAYA-Online-School

Bilingual (Arabic RTL / English LTR) School Management System + Learning Management System — a single secure platform connecting administrators, teachers, students, parents and finance.

**Status: Phase 1–10 delivered (through production deployment readiness: Docker/Nginx stack, monitoring, backups, migration tooling, bilingual manuals, go-live runbooks). The PostgreSQL swap gate is verified live — integration 53/53 and contract 57/57 on PostgreSQL 17.** Remaining items are school-side (UAT, training delivery, go-live execution) — see [docs/TASK_TRACKER.md](docs/TASK_TRACKER.md) and [docs/GO_LIVE_CHECKLIST.md](docs/GO_LIVE_CHECKLIST.md).

## Quick start

```bash
npm install
npx prisma db push        # create/update the database
npm run seed              # bilingual demo data, new empty database only
npm run dev               # http://localhost:3000
```

Environment: copy `.env.example` → `.env` and set `DATABASE_URL` + `AUTH_SECRET` (a private random value of 32 characters or more; the server will not start with the sample value, and `.env.example` shows the command that makes one). The sandbox preview provides a SQLite `DATABASE_URL` automatically; production uses PostgreSQL (see [docs/DATABASE_SCHEMA.md §7](docs/DATABASE_SCHEMA.md)).

For a real school, skip the seed: put a private `SETUP_KEY` in `.env`, start the app and open `/setup` to create the school and its first administrator. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

### Demo accounts (password for all: `Faya@2026`)

The seed makes these. The sign-in page lists them only with `FAYA_DEMO_LOGINS=1` in `.env`.

| Role | Email |
|---|---|
| Super Administrator | superadmin@faya.school |
| School Administrator | admin@faya.school |
| Principal | principal@faya.school |
| Academic Manager | academic@faya.school |
| Teacher | teacher@faya.school |
| Student | student@faya.school |
| Parent / Guardian | parent@faya.school |
| Accountant | accountant@faya.school |
| Admission Officer | admission@faya.school |
| HR Manager | hr@faya.school |
| Librarian | librarian@faya.school |
| IT Support | itsupport@faya.school |

> Demo credentials only — rotate before any real deployment. MFA (TOTP) can be enabled per user; accounts lock for 15 minutes after 5 failed attempts.

## What is implemented (Phase 1–8)

- **Public website** — bilingual hero, stats, programs, announcements, events, contact (all DB-driven).
- **Authentication** — JWT httpOnly session, bcrypt passwords, account lockout, TOTP MFA, login audit.
- **RBAC** — 52 granular permissions, 12 roles, editable permission matrix, multi-role users, edge + page + API + UI enforcement layers.
- **Admin dashboard** — real aggregates: attendance trend (14 days), students by grade, fee collection donut, activity feed, upcoming events.
- **Students (SIS)** — CRUD, search/filters, detail profile with guardians management, enrollments, fee summary, restricted medical notes.
- **Teachers & Staff** — employee directory with departments and teaching flags.
- **Academic setup** — years/terms with activation, grade levels, classes, subjects, teacher assignments, timetable display.
- **Attendance** — class/day session marking (present/absent/late/excused), teacher scoping to own classes.
- **Finance** — fee types, invoices with line items, payments with printable receipts, over-payment protection, expenses.
- **Reports** — CSV exports (students, attendance 30-day, outstanding invoices, staff) audited and Excel-friendly (UTF-8 BOM).
- **Administration** — users, roles/permissions matrix, school settings, audit log viewer, calendar events.
- **Portals** — student portal (grades, assignments, attendance) and parent portal (children overview, outstanding fees) — read-only foundation.
- **i18n & UX** — full AR/EN dictionaries with RTL, dark/light mode, responsive shell, loading/empty/error states, toasts.
- **LMS (Phase 6)** — courses & lessons (video/PDF materials), lesson progress bars with completion tracking, discussion forums with teacher answers, assignments with submissions/late tracking/grading/resubmission.
- **Examinations (Phase 6)** — bilingual question bank (MCQ/true-false/short/essay), online exam delivery with server-enforced timer, autosave and auto-submission, per-attempt question/option randomization, automatic objective grading, manual grading queue with per-question scores, result publication & retake (reopen) controls.
- **Grades & report cards (Phase 6)** — weighted assessment averages (configurable per class-subject), 4.0 GPA + letter grades, bilingual printable report cards (print-to-PDF) with rank and teacher comments, class performance analytics.
- **Operations (Phase 7)** — fee structures + invoice generation, refunds with approval workflow, student statements, employee salaries/contracts, payroll runs & payslips, leave approvals, library (catalog/borrowing/fines), transportation (vehicles/routes/stops/assignments).
- **Integrations (Phase 8 core)** — notification center with bilingual templates, emergency broadcasts and delivery history; email/SMS/WhatsApp adapters (console + HTTP gateway, retry/backoff); automated fee/exam/homework/event reminders; HMAC-signed outbound webhooks with delivery log and retry.
- **Live ops & documents (Phase 8 completion)** — live video sessions (Zoom/Teams/Meet/Jitsi with auto Jitsi rooms), ICS calendar subscription feed, online payment intents with finance confirmation, QR-verified printable receipts and report cards, web push notifications, print/PDF document service.
- **Quality** — 195 Jest unit tests (RBAC, i18n parity, TOTP, finance/CSV math, grading engine, GPA bands, deterministic shuffling), Playwright smoke spec, seed script, audit trail on all mutations.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui-style primitives, Recharts, lucide-react |
| Backend | Next.js route handlers (`/api/v1`) with layered guards (production target: NestJS — see ARCHITECTURE.md §2) |
| Database | Prisma ORM — SQLite in preview, PostgreSQL in production |
| Auth | jose HS256 JWT cookie, bcryptjs, RFC 6238 TOTP |
| Fonts/brand | Alexandria + IBM Plex Sans Arabic; teal `#0B4F4A` / saffron `#F2AE1C` design tokens |
| Tests | Jest + ts-jest, Playwright (config + smoke spec) |

## Scripts

```bash
npm run dev        # development server (port 3000)
npm run build      # production build
npm run test       # Jest unit tests
npm run seed       # demo data for a new empty database; never deletes anything
npm run db:push    # sync Prisma schema
npx playwright test   # e2e (first run: npx playwright install chromium)
```

## Documentation

All project documents live in [`docs/`](docs/): PROJECT_PLAN, REQUIREMENTS, ARCHITECTURE, DATABASE_SCHEMA, API_DOCUMENTATION, DEVELOPMENT_ROADMAP, TASK_TRACKER, SECURITY, DEPLOYMENT, USER_MANUAL, CHANGELOG.

## Development rules honored

No fake buttons (every control performs a real operation) · no mock data in features (all data from DB via seed) · real CRUD everywhere · zod validation on every API request · loading/error/empty states on every list · reusable components · migrations + seed · documented APIs · automated tests · secrets only in `.env` (never in frontend) · Arabic RTL verified · CHANGELOG maintained.

# FAYA-Online-School — User Acceptance Testing (UAT) Plan

Prepared 2026-12-23 as part of Phase 9 (P9-14). Audience: school staff testers.
Environment: staging preview (seeded demo data, password `Faya@2026` for all demo
accounts). Each scenario lists steps and the expected result; testers mark ✅/❌
and note the browser/device used. One pass per scenario per role; report defects
with a screenshot and the URL.

## Round 1 — Administration (SCHOOL_ADMIN `admin@faya.school`, PRINCIPAL `principal@faya.school`)

| # | Scenario | Expected result |
| --- | --- | --- |
| A1 | Sign in with your email + password; switch the language to Arabic | Dashboard loads in your role's view; the whole UI flips to RTL |
| A2 | Admissions: create an applicant, add notes, schedule an entrance exam | Applicant appears in the list with status APPLICANT and a reference number |
| A3 | Admissions: accept the applicant | A student record is created with a sequential `FAYA-STU-####` number |
| A4 | Students: search by Arabic name, export CSV | Search matches; CSV opens in Excel with Arabic rendered correctly |
| A5 | Announcements: publish a bilingual announcement targeted at Parents | It appears in the parent portal immediately |
| A6 | Attendance approval: review today's pending exceptions | You can approve/reject each and see the audit entry |

## Round 2 — Academics (TEACHER `teacher@faya.school`, ACADEMIC_MANAGER `academic@faya.school`)

| # | Scenario | Expected result |
| --- | --- | --- |
| T1 | Take attendance for your class using the QR self check-in code | Students checking in appear within seconds; late arrivals marked LATE |
| T2 | Grade entry: record exam marks for one class subject | Averages and analytics update; students see only their own marks |
| T3 | Online exam: create a quiz with 5 questions, publish it to a class | A student in that class can attempt it once; answers are saved on resume |
| T4 | Assignments: post homework with a due date; grade one submission | Parent/student portals show the assignment and the grade |
| T5 | Leave request: submit one day of leave and approve a colleague's request | Workflow status changes are reflected and logged |
| T6 | Live classroom: schedule a live session and start it | Students see the session card and can join while live |

## Round 3 — Parents and students (PARENT `parent@faya.school`, STUDENT `student@faya.school`)

| # | Scenario | Expected result |
| --- | --- | --- |
| P1 | Sign in and view children, fees and attendance | Only your own children are visible (verified automatically in P9-07) |
| P2 | Pay an outstanding invoice via the online payment flow | Payment intent created; invoice becomes PAID after confirmation |
| P3 | Download the fee statement as PDF | The PDF opens, Arabic text renders, totals match the portal |
| P4 | Verify a receipt: scan its QR code (or open /verify/<code>) | A public, minimal receipt summary is shown; tampered codes are rejected |
| P5 | Send a message to the class teacher; receive the reply | Messages thread is bilingual, notifications arrive |
| P6 | Request a parent meeting with a teacher (portal) | The teacher/admin sees the appointment request |
| P7 | Enable web push notifications, then receive a test broadcast | The push arrives while the tab is closed |

## Round 4 — Support roles (ACCOUNTANT `accountant@faya.school`, HR_MANAGER `hr@faya.school`, LIBRARIAN `librarian@faya.school`)

| # | Scenario | Expected result |
| --- | --- | --- |
| S1 | Accountant: generate refunds for one payment and export the finance report | Refund recorded; report CSV matches invoice totals |
| S2 | HR: run one payroll, open a payslip | Payslip renders in print/PDF view; totals are correct |
| S3 | Librarian: issue a book loan and return it | Loan status transitions OPEN → RETURNED; overdue list updates |
| S4 | Try opening a module outside your role (e.g. librarian → HR) | Access is denied with a clear bilingual message |

## Round 5 — Devices and accessibility (all roles)

1. Repeat A1, P1, P2 on a phone (portrait) — no horizontal scrolling, buttons reachable.
2. Test the language switcher from every dashboard — layout flips correctly both ways.
3. Check print views (fee statement, payslip, report card) on paper/PDF.

## Defect reporting

Record: title, steps, expected vs actual, role + URL, browser + device, screenshot.
Triage: blocking (cannot complete scenario) → high (wrong data/money) → medium
(confusing but workable) → low (cosmetic). Blocking and high defects must be fixed
before production go-live.

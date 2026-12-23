# FAYA-Online-School — Training Program (P10-10/P10-11/P10-12/P10-13)

Trainer outlines for the four go-live audiences. Every session pairs a chapter of
`docs/USER_MANUAL.md` with hands-on practice from `docs/UAT_PLAN.md` on the staging
environment (demo data, password `Faya@2026`). Sessions are 60–90 minutes; bilingual
delivery (Arabic-first for parents, English or Arabic for staff by preference).

## 1. Administrators (P10-10) — 3 sessions

| # | Topic | Manual | Practice |
| --- | --- | --- | --- |
| A1 | Sign-in, MFA enrolment, dashboards, language switching, user management | §2–3, module Users | UAT A1, A5 |
| A2 | Admissions → enrollment lifecycle; students, documents, discipline; announcements | module guides (People) | UAT A2–A4, A6 |
| A3 | Calendar, notifications center, broadcasts + emergency workflow, audit log review | Notifications modules | UAT A5; send a real test broadcast |

Success criteria: an admin can enrol a user with MFA, publish a bilingual announcement,
and explain the audit trail without help.

## 2. IT support (P10-10) — 2 sessions

| # | Topic | Source | Practice |
| --- | --- | --- | --- |
| S1 | Deployment stack (deploy/), health checks, logs, restarts, backups + restore drill | DEPLOYMENT.md, SUPPORT_PLAN.md §2–4 | supervised restore drill |
| S2 | Monitoring (Grafana, alerts), common Tier-1/2 procedures, incident log | SUPPORT_PLAN.md | trigger a deliberate test alert |

Success criteria: IT performs a restore drill and a test alert unassisted (handover
checklist §7 of SUPPORT_PLAN.md).

## 3. Teachers and finance staff (P10-11) — 3 sessions

| # | Topic | Manual | Practice |
| --- | --- | --- | --- |
| T1 | Teacher portal: classes, attendance + QR check-in, lesson workspace | §3, Attendance | UAT T1, T6 |
| T2 | Gradebook, online exam creation, assignments and grading | module guides (Academics) | UAT T2–T4 |
| F1 | Finance: fee structures, invoices, payment confirmation, refunds, statements, payroll | module guides (Finance/HR) | UAT S1, S2 |

Success criteria: a teacher runs one full attendance + grading cycle; finance confirms
one end-to-end payment with receipt verification.

## 4. Parents and students orientation (P10-12) — 1 session (Arabic-first)

| # | Topic | Manual | Practice |
| --- | --- | --- | --- |
| P1 | Sign-in, children overview, fees and online payment, statement PDF | §2, §5 | UAT P1–P3 |
| P2 | Results, report card QR verification, messaging, push notifications | §4, §6, §7 | UAT P4–P7 |
| S-side | Student view: homework submission, exams, results | §8 | UAT T3 (as student) |

Delivered at the parent meeting with printed quick-start cards (one page, bilingual);
recording shared via the notification center.

## Logistics

- Venue: school computer lab + parents' hall; bring 2 assistants per 20 attendees.
- Devices: staff use lab PCs; parents use their own phones (tests the mobile layout).
- Feedback: collect per-session feedback forms; route defects into the incident log.
- Materials: this guide + USER_MANUAL.md (printable) + quick-start cards.

# FAYA-Online-School — User Manual

| | |
|---|---|
| Document | USER_MANUAL.md |
| Project | FAYA-Online-School — Bilingual (Arabic RTL / English LTR) School Management System + LMS |
| Version | 0.3.0 |
| Last updated | 2026-12-22 (Asia/Aden) |
| Audience | School staff, administrators, teachers, accountants, IT support, and portal users |

This manual covers everything delivered in version 0.3.0 (dashboard, students, guardians,
staff, academic setup, attendance, users and roles, announcements, finance basics, reports,
settings, audit log, student and parent portal foundations, the public website, the Phase 4
additions: online admissions with status tracking, the admissions pipeline, the weekly
timetable, QR check-in attendance, absence approvals, monthly attendance summaries, staff
attendance and leave requests, student documents, discipline records, promotion, transfer and
withdrawal, and the academic calendar, and the Phase 5 additions: the three role dashboards at
**Portal (البوابة)** — teacher, student, and parent portals — with teacher attendance taking,
the course and lesson workspace, the gradebook, assignments and grading, student homework,
results and report cards, parent fee statements, permission and meeting requests, in-app
messaging, and notifications). Online examinations and the deeper LMS (discussion forums,
lesson progress tracking) remain planned for later releases and are not described here as
available features.

---

## 1. Conventions

- The interface is fully bilingual. Throughout this manual, key screen names appear in
  English with the Arabic term in parentheses, for example: Students (الطلاب), Attendance
  (الحضور).
- "Administrator" means School Administrator (مدير المدرسة) unless "Super Administrator"
  (مدير النظام) is stated.
- Click paths are written as: **Main menu → Submenu → Action**.
- The system timezone is Asia/Aden by default and can be changed in Settings (الإعدادات).

**What this release does not include yet:** online examinations, discussion forums and lesson
progress tracking, payroll and expenses, library and transport modules, and email/SMS
notifications are planned for later releases; this manual describes only delivered features.

---

## 2. Getting Started and Sign-In

### 2.1 Signing In

1. Open the school application address in your browser.
2. Enter your email and password, then select **Sign in (تسجيل الدخول)**.
3. If your account has two-factor authentication enabled, enter the 6-digit code from your
   authenticator app on the second screen.
4. If you mistype the password 5 times, the account locks for 15 minutes (see
   Troubleshooting, Section 6).

Sessions last 8 hours. After that, the system asks you to sign in again.

### 2.2 Switching Language (AR / EN)

- Use the **language switcher (مبدل اللغة)** in the header: choose **AR** for Arabic or
  **EN** for English.
- The entire interface flips direction: Arabic is right-to-left (RTL) and English is
  left-to-right (LTR). Menus, tables, and forms re-align automatically.
- Your choice is remembered on your next sign-in. Data you enter (such as student names) is
  stored in both languages where the field supports it.

### 2.3 Dark and Light Mode

- Use the **theme toggle (تبديل المظهر)** in the header to switch between **dark mode
  (الوضع الداكن)** and **light mode (الوضع الفاتح)**.
- The choice is saved per device and restored automatically on the next visit.

### 2.4 Signing Out

- Use the profile menu at the top-right and choose **Sign out (تسجيل الخروج)**. Always sign
  out on shared computers.

### 2.5 Demo Accounts (Preview Environment)

The preview environment is seeded with one demonstration account for each role. All demo
accounts use the password **Faya@2026**. The sign-in page lists them only when the server has
`FAYA_DEMO_LOGINS=1`.

| Email | Role | Typical use in the preview |
|---|---|---|
| superadmin@faya.school | Super Administrator | Full platform access, all settings |
| admin@faya.school | School Administrator | Daily school operations and configuration |
| principal@faya.school | Principal | Academic supervision and reports |
| academic@faya.school | Academic Manager | Academic setup and structure |
| teacher@faya.school | Teacher | Assigned classes and attendance marking |
| student@faya.school | Student | Student portal (own data only) |
| parent@faya.school | Parent / Guardian | Parent portal (linked children only) |
| accountant@faya.school | Accountant | Fees, invoices, payments, receipts |
| admission@faya.school | Admission Officer | Enrollment pipeline and student creation |
| hr@faya.school | HR Manager | Staff records |
| librarian@faya.school | Librarian | Staff-level access (library module planned) |
| nurse@faya.school | Health Officer / School Nurse | Student health card (blood type, medical notes) |
| itsupport@faya.school | IT Support | Users, roles, audit log, monitoring |

> **Warning — demo credentials only.** These accounts exist for the preview environment.
> Before production use: change every password, create real accounts for actual staff, and
> enable two-factor authentication (MFA) from each user's profile. MFA is available per user
> and is enforced at sign-in when enabled. Never carry demo credentials into a live school.

### 2.6 Enabling Two-Factor Authentication (Recommended)

1. Open the profile menu (top-right), then **Security (الأمان)**.
2. Select **Enable MFA (تفعيل التحقق بخطوتين)**; a QR code appears.
3. Scan it with any authenticator app (Google Authenticator, Authy, or similar).
4. Enter the current 6-digit code from the app to confirm.
5. From your next sign-in the code is required after your password. Administrators can reset
   MFA for a user who lost their device; the user re-enrolls a new app afterward.

### 2.7 Roles at a Glance

| Role | Main areas of the system |
|---|---|
| Super Administrator | Everything, including platform-wide settings |
| School Administrator | Students, guardians, staff, finance, users, settings; approves refunds and discounted invoices |
| Principal | Supervision views, reports, announcements, approvals |
| Academic Manager | Academic setup, students, attendance reports |
| Teacher | Assigned classes, attendance marking, student lists |
| Accountant | Fee types, invoices, payments, receipts |
| Admission Officer | New students and the enrollment pipeline |
| HR Manager | Staff records |
| IT Support | Users, roles, audit log, technical support |
| Health Officer | The students' health card: blood type and medical notes (read + edit) |
| Student / Parent | Own portal only (see Sections 4.13 and 4.14) |

Two money rules need two people (branch `safety/s5-money`): a refund can only
be approved or rejected by a Super Administrator or School Administrator holding
the `finance:approve` permission — and never by the person who asked for it —
and an invoice with a discount is saved as a draft ("waiting for approval") with
a required reason, which the same approvers issue or cancel; the accountant who
made it cannot decide it. The Finance screen shows the "Waiting for approval"
list to those approvers only. A draft invoice takes no payment and is invisible
to the family until it is issued. Recording a payment twice on the same bill is
refused — the second click answers that the invoice changed and no second
receipt is written.

---

## 3. Interface Overview

- **Sidebar navigation (القائمة الجانبية):** modules filtered by your permissions; you only
  see what your roles allow.
- **Header (الشريط العلوي):** language switcher, theme toggle, notifications bell, profile
  menu.
- **Data tables:** search box, column filters, sorting, and pagination on every list screen.
- **Forms:** required fields are marked; validation messages appear in your current language.
- **Loading, empty, and error states:** every screen shows clear feedback; if an action
  fails, a readable message appears instead of a silent failure.
- **Search and filters:** every list has a search box and filters (grade, class, status,
  date range); filters combine with the Export action (Section 4.10).
- **Sensitive data:** fields you are not permitted to see (for example medical notes) are
  not shown at all, not merely hidden.

---

## 4. Module Guides

Each guide states what the module does and which roles can act in it. "View" means the role
can open and read; "Manage" means create, edit, and (where allowed) deactivate.

### 4.0 Report a Concern (الإبلاغ عن مخاوف) — K1
- Purpose: every signed-in person (student, parent, teacher, staff) can report
  something that worries them. The report reaches the school's named welfare
  officer — never teachers and never parents.
- Where: the "Report a concern" button on the start page of the student,
  parent and teacher portals, on the Safety page, or directly at
  `/safety/report`.
- Steps: choose what it is about (hurt or afraid / bullying / something
  online / a staff member / health or home / something else), who it is
  about, and write what happened (10–4000 characters). If the concern is
  about the welfare officer or their backup, tick the matching question —
  that report goes only to the other one and to the principal.
- After sending you receive a report number and can follow the state on the
  same page under "My reports" (received / being looked at / closed). The
  text is not shown again, because devices may be shared. At most 10 reports
  an hour; the school's work phone is shown on the form and in the refusal.
- Inbox: the named welfare officer and the named backup read the reports at
  `/admin/concerns` (unopened first, working notes, state changes, closing
  needs a reason). An opened report shows the child's name, class and number
  and who reported it; the list shows no names. Naming happens on the Settings page; the school
  administrator cannot read reports. New permission: `concerns:manage`
  (role Student Welfare Officer — مسؤول رعاية الطلاب).

### 4.0b Permissions / Consents (الأذونات) — K2

- Purpose: the school asks the family's permission and the system obeys the
  answer. Nothing is taken away from a family that says no — and "not
  answered" counts as no.
- Kinds: for each child — photos and videos inside the school, photos and
  videos in public, recording of live classes; for each guardian about
  themselves — WhatsApp messages, news and offers.
- Where: the "Permissions" tab in the parent portal. Answer yes or no per
  child; change your mind at any time (every answer is a new row — the
  newest counts). A student cannot answer.
- Text versions: when the school changes a consent text on the Settings
  page, a new version starts and the family is asked again.
- Staff: the student page shows the family's effective decision (yes / no
  with the reason: not answered, disagreed, or said no). Staff holding
  guardian management may record an answer the guardian gave on paper: they
  choose the guardian, the permission (WhatsApp too) and the answer. This is
  how a guardian without an account answers.
- School list: /admin/consents shows who has not answered, by class, with a
  CSV export (students:export).
- WhatsApp: messages on the WhatsApp channel go only to guardians who said
  yes; the broadcast preview shows how many are left out and why.

### 4.0c Message Review (مراجعة الرسائل) — K3

- Purpose: the school can review messages when it needs to — and everybody
  knows it. Every message screen shows "The school can read these messages
  when it needs to." above the compose box.
- Who: the school administrator and the principal. Nobody else — not even a
  platform owner whose account does not also hold one of those roles.
- Where: /admin/messages. Choose a person or a class and a period, write a
  reason (at least 10 characters) — the conversations open only then.
- Rules: read-only (no edit, no delete, no answering, and looking never
  marks a message as read); a reviewer cannot review their own
  conversations here, and their own messages are left out of somebody
  else's look (the answer says how many were left out); every look is
  stored (who, whose, period, reason, when) and listed on the same page —
  nobody can change or delete it. The person search also finds accounts
  that have since been closed (marked "closed"), by English or Arabic name,
  in any letter case.
- Reporting: a received message carries "Report this message" — it opens
  the concern form with the message attached. The welfare officer sees that
  one message's text and who sent it; the sender is never told.
- New permission: `messages:review` (school administrator, principal).

### 4.0d Absence Messages (رسائل الغياب) — K4

- Purpose: the family hears the same day that a child is absent. When the
  teacher marks a child ABSENT today, every guardian of that child who is
  not blocked receives one message — in the app, and on WhatsApp only if
  the family said yes and the school connected a provider.
- The message: the child's name, the date, the school's phone number and
  "answer in the app if you know the reason". Nothing else.
- Dedupe: saving the list again, or two teachers saving at once, never
  doubles a message. If the teacher corrects ABSENT to present or late the
  same day, the guardians who were told get one correction.
- The attendance screen shows how many families were told and how many
  could not be reached — without phone numbers — and has "Try again" for
  the failed ones. Saving answers at once (the counts refresh a moment
  later — the messages are sent right after the save), a teacher sees only
  their own classes' counts, and a correction the same day is a full
  sentence ("arrived late" / "تم تسجيل وصول … متأخرًا اليوم"); an approved
  absence never announces the child absent.
- Settings (school administrator): a switch for the whole feature (in-app is
  on at first) and one for WhatsApp (off), plus the message templates in
  Arabic and English with {{studentName}}, {{date}} and {{schoolPhone}}.

### 4.0e Bus and Handover Records (الباص وسجلات التسليم) — K5

- Pickup lists: each child has one — every unblocked guardian plus people
  the school adds (guardians:manage). The driver chooses from the list; the
  server checks. A blocked guardian shows the driver "Do not hand over.
  Call the school." with no reason. Somebody not on the list can only be
  recorded when the school allows it by phone — the record carries the
  staff member's name and the school is told at once.
- Handover records: one per child, trip and direction; the record time must
  be within the last 24 hours; a duplicate keeps the first. The tablet
  queues records when there is no signal and sends them when it returns.
- Keys: the GPS device key and the driver tablet key are separate; only
  hashes are stored; rotating asks first and warns the bus stops reporting
  until the new key is entered. The driver key expires after the school's
  set number of days.
- Families: positions appear only during a trip window of the child's route
  and 15 minutes fresh — otherwise "not on a trip now". The nearest stop
  name shows when stops carry positions. Inactive buses are hidden.
- The user-facing name is "handover record" (سجل التسليم), not "digital
  signature".
- The driver's dialog shows the child's pickup list (nobody preselected) —
  every unblocked guardian and the people the school added — and below it
  "Somebody else — the school allowed it by phone", which asks for the
  typed name and the staff member who allowed it (chosen from the list the
  server provides). The school and that staff member are told at once when
  a handover is phone-authorized. A name matching a guardian who is
  BLOCKED for that child is always refused with "Do not hand over. Call
  the school." — the reason never shows on the bus.
- Records that could not be sent (no signal) stay on the tablet with their
  record time and go out when the connection returns; a record the server
  refuses for good (a duplicate, a blocked person, a bad request) leaves
  the waiting list with the reason shown.
- Somebody the school added BEFORE a guardian was blocked, and who has that
  guardian's name or phone number, is no longer offered to the driver. The
  school's pickup list shows who that is, so that the office can remove them.
- Only the principal, the school administrator and the admission officer can
  allow a handover by phone.
- Routes carry their trip windows (morning and afternoon, HH:MM) — set
  them on the transport page; the list warns when a route has none, and
  the driver screen and the family view only show a bus position inside a
  window.

### 4.0f AI Study Helper Gates (مساعد الدراسة الذكي) — K6

- The AI helper runs only when the school turned it on (Settings, with the
  written-agreement record) AND the child holds the family's "AI study
  helper" consent (K2). Without both, nothing is sent anywhere.
- If a child's message carries signs of danger, the server answers a fixed,
  kind text with the emergency line and the concern-form button — the text
  never reaches the AI company, nothing is stored, and nobody is notified
  automatically. The wording is "to be approved" by a child welfare
  professional. A dangerous question asked earlier never travels again:
  the conversation history is cleaned of it on the server and on the
  student's own screen.
- The child's name never goes to the provider. Daily limits: 40 turns per
  student (practice aloud counts too), 600 per school — the day is the
  school's own day. Recordings are capped at five minutes and carry their
  real file type; the pronunciation coach always tells the service the
  language is Arabic.
- When the helper is unavailable the student sees the exact reason — the
  school switched it off, the family's consent is missing, or the daily
  limit is reached ("come back tomorrow").
- The student portal is the only page where the microphone is allowed.

### 4.1 Dashboard (لوحة التحكم)

- Purpose: the landing screen with key statistics for the active school.
- Content: total students (إجمالي الطلاب), total teachers and staff, active academic year
  (العام الدراسي النشط), classes and sections, attendance statistics (إحصاءات الحضور),
  recent announcements, and recent activity.
- Roles: all staff roles see the dashboard; cards are filtered by permissions. Parents and
  students see their own portal summary instead.

### 4.2 Students (الطلاب)

- Purpose: the student information register.
- Actions: search and filter by grade (الصف), class (الشعبة), or status; open a student
  profile with personal details, guardian links, enrollment info, and attendance summary.
- Create/Edit: School Administrator, Academic Manager, and Admission Officer can add or edit
  students. Deleting (deactivation) is restricted and is audit-logged.
- Roles: Administrators, Principal, Academic Manager, and Admission Officer manage; Teachers
  view the students of their own classes (homeroom or a subject they teach) and their own
  children. Guardians are shown only to viewers with `guardians:read`; a finance viewer gets
  the main guardian's name and phone; the librarian gets name, number, class and photo.
  Student documents are visible to the document managers, the principal and the family.
- Health card: blood type and medical notes moved to their own card on the student page.
  Only the Health Officer and the Super Administrator can open it (permissions `health:read`
  and `health:manage`); every open is recorded in the audit log. They are never included in
  CSV exports, and saving the student's other data can never empty them. An admission
  officer may type them once when registering a student and cannot read them back.

### 4.3 Guardians (أولياء الأمور)

- Purpose: parent and guardian records and their links to students.
- Actions: add a guardian, attach contact details, and link or unlink children. A guardian
  may have several children; a child may have several guardians.
- Effect of links: a guardian's portal account sees only linked children — this is enforced
  by the system and cannot be bypassed.
- Roles: School Administrator and Academic Manager manage; Principal views.

### 4.4 Teachers and Staff (المعلمون والموظفون)

- Purpose: employee register with roles and assignments.
- Actions: add staff members, record job titles and departments, assign teachers to classes
  and subjects for the active academic year.
- Roles: School Administrator and HR Manager manage staff records; Principal and Academic
  Manager view; Accountant has no access to staff personal files.

### 4.5 Academic Setup (الإعداد الأكاديمي)

- Purpose: the academic structure everything else depends on.
- Components, in order: Academic Years (الأعوام الدراسية) → Terms (الفصول الدراسية) → Grades
  (الصفوف) → Classes/Sections (الشعب) → Subjects (المواد الدراسية).
- Rules: create the year first, then terms inside it, then grades, classes inside grades, and
  subjects. One year is marked active; attendance and enrollment attach to the active year.
- Roles: Academic Manager manages; Principal and Administrators view and approve.

### 4.6 Attendance Marking (تسجيل الحضور)

- Purpose: daily attendance per class.
- Steps for teachers: open the assigned class → choose the date → mark each student Present /
  Absent / Late / Excused → save. The list shows any student already marked for that day to
  prevent duplicates.
- Corrections: an earlier record can be corrected; corrections are audit-logged with the old
  and new value.
- Marking states: **Present (حاضر)**, **Absent (غائب)**, **Late (متأخر)**, **Excused
  (بعذر)** — each session records one state per student per day.
- Roles: Teachers mark attendance for their assigned classes only; Principal, Academic
  Manager, and Administrators view reports; Parents and Students view their own summaries in
  the portal.

### 4.7 Users and Roles (المستخدمون والأدوار)

- Purpose: account administration and permission control.
- Actions: create user accounts, assign one or more roles to a user, reset a password, unlock
  a locked account, reset a user's two-factor authentication when the device is lost, and
  deactivate accounts.
- Permissions model: permissions use `module:action` keys (for example `students:create`) and
  are attached to roles. A user with multiple roles receives the union of their permissions.
  The Roles screen shows the permissions the code grants to each role — it is read-only, and
  saving changes there is refused (the server reads permissions from the code, rbac.ts).
  New with the health repair: `health:read` and `health:manage` belong only to the
  Health Officer role and the Super Administrator. A school administrator can assign the
  Health Officer role without holding those permissions themselves (they never see the data).
- Roles: School Administrator manages; IT Support manages accounts and reviews the audit log;
  Super Administrator controls platform-wide settings.

**Invitations.** To give a student, parent or employee a login, open the student page or the
staff list and press **Invite**. Copy the link and hand it over yourself; it works once, for
7 days, and nothing is sent for you. Parents then wait under **Administration →
Invitations** until you check who they are and approve them. You can only give roles that do
no more than your own.

### 4.8 Announcements (الإعلانات)

- Purpose: school-wide notices shown on dashboards and portals and on the public website when
  marked public.
- Actions: create an announcement with a title and body in Arabic and English, set a publish
  window, and mark it public (appears on the public website) or internal (signed-in users
  only).
- Roles: Principal, Academic Manager, and Administrators publish; other staff view.

### 4.9 Finance (الشؤون المالية) — Basics

Delivered scope: fee types, invoices, payments, and printable receipts.

- **Fee Types (أنواع الرسوم):** define recurring or one-time fees (tuition, transport,
  activities) with default amounts. Managed by the Accountant and School Administrator.
- **Invoices (الفواتير):** create an invoice for a student by selecting fee lines; the total
  is computed by the system from the lines and cannot be overridden. Invoice numbering is
  per school and sequential. The form carries a **School year (العام الدراسي)** field, set
  to the active year; clear it for an invoice that belongs to no year — it then counts for
  the year its issue date falls in. Fee generation always stamps the invoices it creates
  with the generated year, so pressing generate twice never bills a student twice, and
  next year's fees can go out early without blocking this year's.
- **Payments (المدفوعات):** record a payment against an invoice with amount, method, and
  date. The system rejects any payment larger than the remaining outstanding balance, and
  rejects duplicate submissions. A **mobile wallet (محفظة إلكترونية)** payment picks the
  school wallet the money was sent to; the school lists its wallets on the online
  payments screen beside the bank details (name in English and Arabic, the school's
  number in that wallet, active or not). A reference is required for wallet and
  bank-transfer payments. If the same reference is entered twice, the second save is
  refused with the earlier receipt number — one transfer that really pays for two
  children can be booked again on purpose after confirming.
- **Receipts (الإيصالات):** after a payment is saved, a printable receipt is generated with
  the school name, receipt number, student, amount, and date.
- **Credit notes (الإشعارات الدائنة):** a wrong invoice is never deleted — the finance office
  uses **Cancel or reduce** on the Finance screen, which asks for a credit note over
  everything not credited yet, or over a part of it. A second person with the approval right decides it in the
  Waiting-for-approval tab. Nothing paid: the invoice becomes cancelled. Something paid: the
  screen says how much the school has to give back, and the money goes back through a refund;
  when the refund is paid out the invoice becomes cancelled. Marking a refund as paid records
  who paid it, when and by which channel (the channel is required) — and the family owes that amount again unless a
  credit note first took it off (the refund form and the approval say so in plain words).
  The family sees and prints its approved credit notes from the portal. The written reason
  stays with the staff; the family never reads it.
- **Daily closing (جرد اليوم):** the Finance screen carries a **Daily closing** tab for the
  finance office (families and teachers never see it). The person counts the money first —
  the form asks for the counted cash, the bank, the card, online and each wallet — saves,
  and the server then answers with the expected sums per channel and the differences. A
  difference needs a reason. Every channel marked with * holds money and has to be counted;
  enter 0 if nothing is there. Somebody else with the approval right confirms the closing or
  sends it back with a reason; a sent-back closing takes new counts on the same payments and
  cannot be confirmed before it was counted again. Whoever counted last cannot confirm.
  A confirmed closing never changes. A printable page with two signature lines and a CSV
  export are there for the office. The closing counts the families' payments and refunds
  only — not expenses, and not the change money in the box.
  **A payment typed with a wrong amount** is never deleted: correct it with a refund, and
  the next closing counts both. Example: the tuition of 500 is recorded as 5000 by mistake.
  Ask a refund of 4500 against that receipt (approved and marked as paid), so the family's
  invoice shows the right 500 again. The day's closing then shows received 5000 and given
  back 4500 on the cash line — expected 500 — and the next closing carries the refund too,
  so the drawer and the app agree.
- **Instalments (الأقساط):** an open invoice can be paid in 2–12 parts, each with its own
  due date. The form fills the dates a month apart, and each date can be changed. Use **Split into instalments** on the Finance screen for one invoice, or the
  instalments card on the Fee structures tab for a whole fee generation (the same parts and
  the same dates for everyone). A plan can be replaced while the invoice is open; a reason
  is required and the replacement is logged; what the family owes never changes. The parts
  sum to exactly the invoice's total — the system splits in whole numbers and the last part
  takes the rest. Fee reminders go to the open part and its date; overdue parts have their
  own reminder choice on the reminders screen. The family sees the plan under the invoice
  and the pay page offers the next open part's amount.
- Roles: Accountant and School Administrator manage finance; Principals view reports;
  parents see their own children's invoice status in the portal (read-only).
- Example: an invoice with tuition 450 and transport 100 shows a total of 550 computed by
  the system. A payment of 200 leaves an outstanding balance of 350; a second payment of
  400 is rejected because it exceeds the outstanding balance.

### 4.10 Reports and CSV Export (التقارير والتصدير)

- Purpose: operational reports and data export.
- Actions: open a list view, apply filters, then use **Export CSV (تصدير CSV)**. Exports
  respect the filters on screen and your permissions: you can never export data you cannot
  see.
- Files are UTF-8 with BOM so Arabic text opens correctly in Excel.
- Export actions are recorded in the audit log (who exported what and when).
- Roles: Administrators, Principal, Academic Manager (academic lists); Accountant (financial
  lists).

### 4.11 Settings (الإعدادات)

- Purpose: school profile and application defaults.
- Content: school name and contact details in Arabic and English, default language, default
  timezone, academic defaults, and module switches where applicable.
- Roles: School Administrator writes; Super Administrator manages platform-level settings.
- Every settings change is audit-logged.

### 4.12 Audit Log (سجل التدقيق)

- Purpose: a read-only, append-only record of critical actions.
- Content: who did what, to which record, when, and from which IP address. Includes sign-in
  events, permission changes, student and financial record changes, settings changes, and
  exports.
- Filters: by user, action type, entity, and date range.
- Roles: School Administrator and IT Support view; nobody can edit or delete entries.

### 4.13 Student Portal (بوابة الطالب) — Foundation

- Purpose: a simple personal area for students.
- Content in this release: own profile, attendance summary, school announcements, and the
  weekly timetable and school events (read-only).
- Planned later: online examinations and the deeper LMS (discussion forums, lesson progress
  tracking); the delivered portal is described in Section 4.33.
- Access: only the student's own data; no other student can be reached, even by changing the
  address in the browser.

### 4.14 Parent Portal (بوابة ولي الأمر) — Foundation

- Purpose: a follow-up area for guardians.
- Content in this release: list of linked children (أبناء مرتبطون), each child's attendance
  summary, announcements, each child's weekly timetable and school events (read-only), and
  invoice/payment status for their children (read-only).
- Access: strictly limited to children linked by the school (see Section 4.3).
- Planned later: online payments; the delivered portal is described in Section 4.34.

### 4.15 Public Website (الموقع الرسمي)

- Purpose: the school's public face; no sign-in required.
- Content in this release: school home page, about sections, news and public announcements,
  and contact information — all rendered in the visitor's chosen language with correct
  RTL/LTR direction.
- Privacy: the public site shows no personal data of students or staff.

### 4.16 Online Admission Application (التقديم الإلكتروني)

- Purpose: lets parents and applicants apply to the school from a browser, without signing in.
- How to apply: open **/apply** — the page opens in Arabic (RTL); use the language switcher
  (مبدل اللغة) to switch to English, exactly as described in Section 2.2 → fill in the student
  and guardian details → **Submit (إرسال)**. A valid submission returns a reference number in
  the form `FAYA-ADM-YYYY-NNNN`; save it.
- Tracking: enter the reference number and the parent phone in the status tracker on the same
  page; the lookup is public but rate-limited, and both values must match.
- Status meanings: **New (جديد)** received and not yet reviewed; **Under review (قيد
  المراجعة)** an admissions officer is reviewing it; **Interview (مقابلة)** an interview step
  is in progress; **Approved (مقبول)** accepted and awaiting enrollment; **Rejected
  (مرفوض)** not accepted; **Enrolled (تم التسجيل)** the applicant has become a student.
- Roles: applying and tracking need no account; staff-side processing is Section 4.17.

### 4.17 Admissions Pipeline (مسار القبول)

- Purpose: the working area where applications move from New to Enrolled.
- Steps: open **Admissions (القبول)** → filter the pipeline by status, grade, or search → open
  an application → record interview, approval, or rejection notes → set the decision; the
  status follows the workflow order shown on screen.
- Enrolling: for an **Approved (مقبول)** applicant use **Enroll (تسجيل)** — the system creates
  the student record, links the guardians, and creates the enrollment in one transaction, then
  marks the application **Enrolled (تم التسجيل)**.
- Roles: Admission Officer and School Administrator manage the pipeline; Principal views.

### 4.18 Timetable (الجدول الدراسي)

- Purpose: the weekly timetable, shown as a Sunday–Thursday grid per class.
- Steps: open **Timetable (الجدول الدراسي)** → choose the class and academic year → add a slot
  with day, period, subject, teacher, and room → save; delete a slot from its row when the
  schedule changes.
- Conflict warnings: the system checks teacher, class, and room clashes (a room booked twice
  in the same period is also caught) before saving and shows a warning toast in your current
  language; wording is provided in both Arabic and English. Change the day, period, teacher,
  or room to resolve the clash.
- Visibility: students and parents see the timetable read-only in their portals (Sections 4.13
  and 4.14).
- Roles: School Administrator and Academic Manager manage; teachers, students, and parents
  view.

### 4.19 Staff Attendance (حضور الموظفين)

- Purpose: the daily attendance roster for teachers and staff.
- Steps: open **Staff Attendance (حضور الموظفين)** → pick the date → set each staff member's
  status — **Present (حاضر)**, **Absent (غائب)**, **Late (متأخر)**, **Leave (إجازة)**, or
  **Remote (عن بعد)** — enter check-in and check-out times where they apply → save.
- Roles: School Administrator and HR Manager record; Principal and Academic Manager view.

### 4.20 Leave Requests (طلبات الإجازة)

- Submitting (staff): open **Leave Requests (طلبات الإجازة)** → enter the dates and the reason
  → submit; the request starts as pending.
- Deciding (admin): open the pending list → **Approve (اعتماد)** or **Reject (رفض)**, adding a
  note where useful; the requester sees the decision in their own list.
- Roles: all staff submit; School Administrator and HR Manager decide.

### 4.21 QR Attendance and Check-in (الحضور برمز QR)

- Purpose: session attendance in which students check themselves in by scanning a code.
- Steps: create an attendance session for the class and period → the system generates a signed
  QR code and link → display it at the door or share the link → students open **/check-in** on
  their phones (the page follows the Arabic/English toggle described in Section 2.2) and
  confirm the check-in.
- Validation: every scan is checked against the session token and the student's session;
  expired, reused, or forged tokens are rejected with a clear message.
- Late marking: a check-in after the session's late threshold records the student as
  **Late (متأخر)** rather than present.
- Roles: Teachers and Administrators run sessions; students check in from their own devices.

### 4.22 Absence Approvals (اعتماد الغياب)

- Purpose: reviewing the absence reasons submitted for students and deciding each case.
- Steps: open **Absences (الغياب)** → read the submitted reason → **Approve (اعتماد)** or
  **Reject (رفض)** → the decision is recorded against the student and the date.
- Informing parents: the decision is visible to the parent in the parent portal for the linked
  child (Section 4.14); no email or SMS notification is sent in this release.
- Effect: an approved absence is excluded from the attendance percentages (Section 4.23). If
  the student checks in to a session anyway, the approval state is reset.
- Roles: School Administrator, Academic Manager, and Principal decide.

### 4.23 Monthly Attendance Summary (ملخص الحضور الشهري)

- Purpose: monthly attendance percentages per student and per class.
- Reading the numbers: the percentage is computed over the month's records with excused
  absences excluded — an approved excuse neither counts against the student nor inflates the
  total; unapproved absences lower the percentage.
- Consistency: the student and parent portal percentages use the same excused-exclusion
  formula as the admin summaries, so the numbers always agree.
- Roles: staff view reports; students and parents see their own summary only.

### 4.24 Student Promotion (ترحيل الطلاب)

- Purpose: the end-of-year rollover that moves students between grades and academic years.
- Steps: open **Promotion (الترحيل)** → choose the source year and the target year → review
  the suggested grade mappings → set each student's decision — **Promote (ترقية)**, **Hold
  back (إعادة)**, or **Graduate (تخرج)** → check the preview → commit the rollover.
- Retained students: a held-back student is re-enrolled automatically in the target academic
  year at the same grade; no manual re-enrollment is needed.
- Manual review: a student with no attendance to judge by (no records, or every absence
  excused) is listed under **Manual review (مراجعة يدوية)**. Choose promote or held back for
  each one. A student you leave undecided stays in the old class, and shows up again the next
  time you open the preview.
- Roles: School Administrator and Academic Manager run the rollover.

### 4.25 Transfer and Withdrawal (النقل والانسحاب)

- Purpose: recording that a student has left the school — transferred to another school or
  withdrawn by the family.
- Steps: open the student profile → change the status to **Transferred (منقول)** or
  **Withdrawn (منسحب)** with the effective date → save.
- What happens to the records: records are retained, not erased; the student leaves the active
  lists and attendance, and the status remains visible on the profile.
- Roles: School Administrator records the change; other staff see the status on the profile.

### 4.26 Student Documents (مستندات الطالب)

- Purpose: attaching documents such as certificates and forms to the student's file.
- Steps: open the student profile → **Documents (المستندات)** → upload the file → classify it
  by choosing the document type → after review, **Verify (اعتماد)** or **Reject (رفض)** it.
- Downloading: file download is permission-gated — a role without the permission can see that
  the document exists but cannot open or download the file.
- Roles: School Administrator and authorized staff manage; access to file contents follows the
  document permissions.

### 4.27 Discipline Records (السجل التأديبي)

- Purpose: recording behavioral incidents and their follow-up.
- Steps: open the student profile → **Discipline (السجل التأديبي)** → record the incident with
  its **category (التصنيف)** and the **action (الإجراء)** taken → add a follow-up and track it
  until it is closed.
- Roles: School Administrator and Principal manage; authorized staff view.

### 4.28 Academic Calendar (التقويم الدراسي)

- Purpose: school-wide events such as term start, holidays, and activity days.
- Steps: open **Calendar (التقويم)** → add an event with the title in Arabic and English, the
  date, and the type → save.
- Visibility: events appear in the student and parent portal calendars (Sections 4.13 and
  4.14) next to the timetable.
- Roles: Academic Manager and School Administrator manage; portal users view read-only.

### 4.29 Teacher Portal Overview (بوابة المعلم)

- Purpose: the teacher's daily working area at **Portal (البوابة)**; signing in as a teacher
  opens the teacher dashboard with bilingual tab navigation.
- Tabs: My classes (صفوفي) with student counts and homeroom badges, attendance, the course and
  lesson workspace (Section 4.30), the gradebook (Section 4.31), assignments (Section 4.32),
  and meeting requests (Section 4.36).
- Attendance: open the class → choose the date → mark each student **Present (حاضر)** /
  **Absent (غائب)** / **Late (متأخر)** / **Excused (بعذر)** → save; a mark-all helper fills the
  whole roster, and the entry reuses the Phase 4 attendance sessions (Section 4.6).
- Meeting requests: incoming parent requests are handled with **Approve (اعتماد)**, **Decline
  (رفض)**, propose a new time, or complete.
- Roles: Teachers see only their assigned classes and the subjects they teach; users holding
  only admin-family roles continue to the admin area instead of a portal dashboard.

### 4.30 Course and Lesson Workspace (مساحة المقررات والدروس)

- Purpose: the teacher's content area — today's teaching schedule plus the full course
  manager.
- Today's schedule: opens with the day's periods taken from the timetable (Section 4.18).
- Courses: create, edit, and **Publish (نشر)** courses; published courses appear to the
  students of the class in their portal (Section 4.33).
- Lessons: add lessons with the title in Arabic and English, content, a video link, and
  material links; edit or delete a lesson from its course at any time.
- Roles: Teachers manage their own courses and lessons; students view published courses
  read-only.

### 4.31 Gradebook Entry (إدخال الدرجات)

- Purpose: recording assessment scores in the **Gradebook (سجل الدرجات)**.
- Steps: choose the term, class, and subject → the subject picker offers only the subjects the
  teacher actually teaches → enter the per-student record rows (five grade types) → save in
  bulk.
- Validation: rows follow the class roster and scores outside the allowed range are rejected
  before saving; a per-student average is shown while entering.
- Roles: Teachers grade students in their own class rosters only; results reach students and
  parents through their portals (Sections 4.33 and 4.34).

### 4.32 Assignment Creation and Grading (إنشاء الواجبات وتصحيحها)

- Purpose: the assignment cycle for teachers, from creation to graded feedback.
- Create: open **Assignments (الواجبات)** → choose the class → set the due date and the
  maximum score → save; the assignment becomes visible to the class.
- Grade: open the assignment's submission list → enter the score and feedback per student →
  save; the student and their guardians are notified automatically.
- Roles: Teachers manage assignments for their classes; students submit through the student
  portal (Section 4.33); parents follow read-only (Section 4.34).

### 4.33 Student Portal Overview (بوابة الطالب)

- Purpose: the student's complete working area at **Portal (البوابة)**, extending the
  foundation of Section 4.13 (profile, attendance summary, announcements, timetable, events).
- Overview: attendance rate, upcoming assignments with their submission status, the upcoming
  exam schedule, recent grades, and unread counters.
- My courses (مقرراتي): the published course catalog for the student's class; a lesson opens a
  viewer with content, video, and materials and **Previous (السابق)** / **Next (التالي)**
  navigation.
- Homework (الواجبات): submit text and/or a file (type and size validated); submissions after
  the due date are flagged late, resubmission resets grading after confirmation, and the
  teacher's feedback and score appear on the submission.
- Results (النتائج): per-term grades with subject averages and published report cards showing
  the average, rank, homeroom comment, and subject breakdown.
- Exams and notifications: an exam schedule tab and the notifications bell with **Mark as read
  (تحديد كمقروء)** / **Mark all as read (تحديد الكل كمقروء)** (Section 4.38).

### 4.34 Parent Portal Overview (بوابة ولي الأمر)

- Purpose: the parent's follow-up area at **Portal (البوابة)**, extending the foundation of
  Section 4.14.
- Child switcher (مبدل الأبناء): every tab follows the selected child; switching the child
  switches all the data shown.
- Overview per child: outstanding fee balance (الرصيد المتبقي), attendance rate, and absences
  this month.
- Tracking: homework and exam schedules (read-only), results with report cards, fee statements
  (كشوف الرسوم) — invoices with status badges, balance, and the payments list — and a monthly
  absence breakdown with the recent records.
- Roles: strictly limited to children linked by the school (Section 4.3); no other student's
  data is reachable.

### 4.35 Permission Requests (طلبات الإذن)

- Purpose: parents ask the school for a permission and follow the decision.
- Steps: select the child → open **Permission Requests (طلبات الإذن)** → choose the type —
  **Early pickup (استلام مبكر)**, **Leave (خروج)**, **Visitor (زائر)**, or **Other (أخرى)** →
  describe the request → submit.
- Status: every request shows its status and, once decided, the decision note.
- Notifications: the outcome arrives in the notifications feed (Section 4.38).
- Roles: Parents submit for their linked children; staff roles holding the `students:update`
  permission (including admission officers) list and decide the requests.

### 4.36 Meeting Requests (طلبات الاجتماع)

- Purpose: booking a conversation between a parent and a teacher.
- Parent side: select the child → open **Meeting Requests (طلبات الاجتماع)** → choose the
  teacher → propose a time and write the reason (a reason is required) → send; when a teacher
  proposes a new time, approve or decline the proposal from the same page.
- Teacher side: incoming requests appear in the teacher portal (Section 4.29) with approve,
  decline, propose-new-time, and complete actions.
- Notifications: both sides see status changes in the notifications feed (Section 4.38).
- Roles: Parents of linked children and their children's teachers.

### 4.37 Messages (الرسائل)

- Purpose: in-app messaging instead of outside channels.
- Who can message whom: the class-linkage policy connects teachers with the parents and
  students of their classes; contact directories show only eligible people, and staff roles
  outside the portals see an empty directory.
- Steps: open **Messages (الرسائل)** → **Compose (إنشاء رسالة)** → pick the recipient from the
  directory → write the subject and body → send; **Inbox (الوارد)** and **Sent (المرسلة)**
  list conversations with unread counters.
- Read receipts (تأكيد القراءة): the sender sees when a message has been read.
- Roles: Teachers, students, and parents of linked children only.

### 4.38 Notifications (الإشعارات)

- Purpose: the feed that reports activity across every portal workflow.
- Content: notifications arrive for grading and feedback, permission and absence decisions,
  meeting updates, and new messages, with titles in the interface language (Arabic or
  English).
- Actions: open the bell in the header → **Mark as read (تحديد كمقروء)** for one item or
  **Mark all as read (تحديد الكل كمقروء)** for all; unread counters also appear on the portal
  overview.
- Roles: every signed-in user sees only their own notifications.

### 4.39 Bringing in the School's Data (استيراد بيانات المدرسة)

- Purpose: one screen — **Import (الاستيراد)** — that brings the school's own lists into
  the system from CSV files or pasted cells: classes, fees, staff, students (with their
  guardians), and guardians for existing children. Every kind has its own downloadable
  template under **Download template (تنزيل القالب)**; each template holds one invented
  EXAMPLE-ROW that the import refuses, so a template can never be imported by mistake.
- Preparing the file: the first row must be the column titles (Arabic or English, any
  order); save as CSV from Excel ("CSV UTF-8") or copy the cells and paste them into the
  paste box. An `.xlsx` file cannot be read — copy the cells instead. Windows-1256
  (Arabic Windows) files, semicolon or tab separators, quoted cells and Arabic digits
  are all handled. A file carries at most 2000 rows and 2 MB.
- The trial run always comes first: **Trial run (تجربة)** reads the file, checks every
  value and shows what is new, what is already there (and what differs), every fault with
  its line and column, and the questions below. Dates show their month as a word, so a
  swapped day and month is easy to see. The faults and differences download as a CSV.
  Nothing is written during a trial.
- Questions only staff can answer. When a guardian's phone is in the school already, the
  screen shows that person, their children and whether they have a login: answer *the same
  person* or *somebody else*. One button answers for everybody whose phone AND name are
  the same. A child with the same name and birthday but another number is a question too.
  After answering, press **Check again with my answers**. A row without an answer is not
  imported.
- The import: with faults in the file the button stays off until the file is corrected or
  **Import only the good rows (استيراد الصفوف السليمة فقط)** is ticked. Everything that is
  imported is saved together, or nothing is. When the school's data moved in between, the
  screen shows the new result and nothing is written.
- What an import never does: it never creates a login, never sends a message, never
  stores the file itself, never changes a person, class or fee that is there, and never
  imports blood type, medical notes, custody, salary or a password.
- Guardians: the first guardian of a child becomes main and emergency contact. The same
  phone and the same name inside one file is one person, so brothers and sisters share
  them. A guardian who is blocked for a child cannot come back for that child, also not
  under another spelling or with +967 in front.
- A full class: the rows that do not fit are faults, and the screen says how many seats
  are missing. Raise the class's capacity, or put those children in another class.
- Taking an import back: under **Past imports (الاستيرادات السابقة)** press **Take back
  (تراجع)**. The list shows by number what would go and what stays and why. A record stays
  when anything in it was changed after the import, when it has a login, or when something
  uses it (attendance, an invoice, a document). Confirm with a reason, which is stored on
  the import. Children who were in the school before are never deleted, and the same file
  can be corrected and imported again.
- Roles: staff need the matching permission — classes manage, finance manage, staff
  create, students create, or guardians manage — for the kind they run, and the same
  permission to take an import back.

### 4.40 Messages That Leave the School (الرسائل الصادرة)

- Purpose: **Notifications (الإشعارات) → Delivery history (سجل التسليم)** shows every
  message the school sent or is about to send, with the counts on top.
- What the statuses mean: **Queued (في الانتظار)** = written and waiting; **Sending
  (جارٍ الإرسال)** = the sender has it; **Sent (أُرسلت)** = the company took it;
  **Delivered / Read** = the company reported it arrived and was read; **Simulated
  (محاكاة)** = the channel is not connected — nothing left the school; **Failed
  (فشلت)** = the company refused it; **Unknown (غير معلوم)** = the company never
  answered — the family may have got it already; **Expired (انتهت)** = too late to
  matter; **Cancelled (أُلغيت)** = the school called it off (a consent taken back, a
  blocked guardian, an invoice paid since).
- Nothing sends inside the button press: the rows are written and the sender does
  the rest, right after and then once a minute. A message that certainly never left
  (no connection, or the company said "slow down") is tried again by itself, at most
  five times with growing pauses.
- Nothing goes out twice: pressing "Send reminders" twice sends once — the second
  press answers how many went out already.
- Recipients are shown with the last three digits of a phone number, or the first
  letter and the domain of an e-mail — never the whole contact.
- **Try again (حاول مرة أخرى)** appears on failed messages. On an unknown one the
  screen first says that the family may have got it already and asks to confirm.
- Phones leave the school in the international form (+967…); a number the school
  cannot read fails with a code instead of being guessed.
- Absence messages keep their own rules; a family counts as "told" only when a
  message really left the school.

---

## 5. Daily Workflows (Quick Recipes)

### 5.1 Enroll a New Student

1. **Academic Setup** — confirm the active academic year, grade, and class exist.
2. **Students → New Student (طالب جديد)** — fill personal details in Arabic and English.
3. **Guardians** — create or select the guardian and link the child.
4. **Users (optional)** — create portal accounts for the student and guardian.
5. **Finance** — issue the enrollment invoice if applicable.

### 5.2 Morning Attendance

1. Sign in as Teacher; open **Attendance (الحضور)**.
2. Select class and today's date; mark students; save.
3. Late corrections the same week are allowed and are audit-logged.

### 5.3 Issue an Invoice and Record a Payment

1. **Finance → Invoices (الفاتورات)** — create the invoice with fee lines; verify the total.
2. **Finance → Payments** — record the payment; the outstanding balance updates instantly.
3. Print the **Receipt (الإيصال)** for the parent.

### 5.4 Publish a Notice

1. **Announcements → New (إعلان جديد)** — write the Arabic and English text.
2. Choose internal or public visibility and the publish window; save.

### 5.5 Unlock an Account or Reset a Password

1. **Users and Roles (المستخدمون والأدوار)** — find the user.
2. Use **Unlock (فتح القفل)** for a locked account, or **Reset Password (إعادة تعيين كلمة
   المرور)**; the user sets a new password at next sign-in.
3. Both actions are written to the audit log.

### 5.6 Enroll an Approved Applicant

1. **Admissions (القبول)** — filter the pipeline to **Approved (مقبول)**.
2. Open the application, check the notes, and use **Enroll (تسجيل)**.
3. The system creates the student, guardian links, and enrollment in one step; confirm the new
   student under **Students (الطلاب)**.

### 5.7 Run a QR Check-in Session

1. **Attendance → New Session (حصة جديدة)** — choose the class and period; the QR code and
   link appear.
2. Display the QR code at the door or share the link; students open **/check-in** on their
   phones.
3. Check-ins are recorded as students scan; arrivals after the late threshold are marked
   **Late (متأخر)**.

### 5.8 Close the Year with Promotion

1. **Promotion (الترحيل)** — choose the source and target years; review the suggested grade
   mappings.
2. Set each student's decision (promote, hold back, graduate) and check the preview. Decide
   for each student under **Manual review**.
3. Commit the rollover; held-back students are re-enrolled in the same grade in the target
   year automatically.

### 5.9 Take Class Attendance from the Portal

1. Sign in as Teacher; open **Portal (البوابة)** → **My classes (صفوفي)**.
2. Choose the class, pick the date, and mark each student — or use the mark-all helper and
   adjust the exceptions.
3. Save; the entry feeds the same attendance records and percentages as Section 4.23.

### 5.10 Grade an Assignment

1. Sign in as Teacher; open **Portal (البوابة)** → **Assignments (الواجبات)** → open the
   assignment.
2. Open the submission list and enter the score and feedback for each student; save.
3. The student and their guardians are notified automatically.

### 5.11 Submit Homework (Student)

1. Sign in as Student; open **Portal (البوابة)** → **Homework (الواجبات)**.
2. Open the assignment, write the text answer and/or attach the file (type and size are
   validated), and submit.
3. After the due date the submission is flagged late; resubmitting (after confirmation) resets
   grading. The teacher's score and feedback appear with the submission and in Results
   (النتائج).

### 5.12 Request a Meeting (Parent)

1. Sign in as Parent; select the child in the portal, then open **Meeting requests (طلبات
   الاجتماع)**.
2. Choose the teacher, propose a time, write the reason, and send.
3. Follow the status and notifications for the teacher's approval, decline, or proposed new
   time; approve or decline a proposed time from the same page.

---

## 6. Troubleshooting

| Problem | Likely cause | What to do |
|---|---|---|
| Account locked (الحساب مقفل) | 5 failed sign-in attempts | Wait 15 minutes and try again; or ask an administrator / IT Support to unlock it immediately from Users and Roles. All unlock actions are audit-logged. |
| Forgot password (نسيت كلمة المرور) | — | Ask your School Administrator or IT Support to reset it from Users and Roles. You will set a new password at next sign-in. Self-service email reset is planned for a later release. |
| Lost MFA device | Two-factor authentication enabled | Ask an administrator to reset MFA for your account; re-enroll your new authenticator app at next sign-in. |
| Wrong language (اللغة غير صحيحة) | Language switched accidentally | Use the AR/EN switcher in the header; the layout direction changes immediately and your choice is remembered. |
| Permission denied (ليست لديك صلاحية) | Your roles lack the required permission | Confirm the expected action with your administrator; if it is part of your job, ask them to assign the correct role. The system blocks the action server-side, not just visually. |
| Arabic text garbled in exported file | Opened without UTF-8 | The CSV is UTF-8 with BOM; open it with Excel's import or a modern editor. |
| Data looks stale after a change | Cached page | Refresh the page; if it persists, sign out and sign in again. |
| Payment rejected | Amount exceeds the invoice outstanding balance, or duplicate submission | Check the invoice balance; record the correct amount. Every rejection is explained in the message and does not change data. |

---

## 7. Frequently Asked Questions

**Q: Can one person hold more than one role?**
A: Yes. Assign multiple roles from Users and Roles; effective permissions are combined. For
example, a Vice Principal can receive the specific subset of permissions the school decides.

**Q: What do parents see exactly?**
A: Only their linked children: profile summary, attendance summary, announcements, and the
children's invoice status (read-only). Medical notes and other students' data are not shown.

**Q: Can a teacher see all students in the school?**
A: No. Teachers see students in their assigned classes for the active academic year.

**Q: Who can change a student's attendance history?**
A: The teacher who marked it can correct it shortly after; all corrections are recorded in
the audit log with old and new values. Administrators can correct records within policy.

**Q: Are financial numbers editable after saving?**
A: Invoice totals are always computed from fee lines by the system. Payments are permanent
records; mistakes are corrected with proper compensating entries (reversal workflow planned
for the finance deepening release).

**Q: How do I enable two-factor authentication?**
A: Open your profile menu → Security → enable MFA, scan the QR code with any authenticator
app, and confirm with a current code. It will be required at every sign-in afterward.

**Q: Are the demo accounts safe for production?**
A: No. They exist only for the preview. Before production, change all passwords, create real
accounts, and enable MFA for administrators (see the warning in Section 2.5).

**Q: Does the system work on phones and tablets?**
A: The interface is responsive and works in modern mobile browsers. Dedicated mobile apps are
planned after the web platform is stable.

**Q: How is my language preference stored?**
A: Per user account, and per device for the theme. Both change instantly without reloading
the whole session.

**Q: Where can I see who changed a record?**
A: In the Audit Log (سجل التدقيق), if your role includes audit access. Entries cannot be
edited or deleted by anyone.

**Q: Can an administrator unlock my account immediately?**
A: Yes. Unlock is instant from Users and Roles and is audit-logged; the 15-minute lock also
expires automatically.

**Q: What happens when a student record is deleted by mistake?**
A: Records are deactivated (soft delete) rather than erased; an administrator can restore
the record, and the action appears in the audit log.

**Q: Are exports limited to what I can see?**
A: Yes. Export respects your permissions and the filters applied on screen, and every export
is recorded in the audit log.

---

## 8. Support

- First line: your School Administrator or IT Support (الدعم الفني).
- Security concerns: report to IT Support immediately; do not attempt to test the system
  beyond your permissions — unauthorized access attempts are recorded.
- Feature requests and defects: submit through the school's support channel with the screen
  name, your role, the time, and a description in Arabic or English.

# Changelog

## Review of T1 to T5 (2027-01-02, branch `fix/t-review`)

- New student form sends blood type and medical notes again. The edit form loads the saved
  Arabic name parts, proposes a split only by a button, keeps a corrected full name, and can
  empty a field or take a child out of a class.
- Import: one way of writing for all five kinds (src/lib/import/core.ts). The trial runs again
  inside the transaction, a refused import leaves no entry, faults stop it until staff choose
  the good rows, and existing guardians and possible doubles are questions on the screen.
- Staff import keeps every column and recognises who is there. Fees follow the school year
  column. Relationship, both guardians and a repaired phone are kept and shown.
- Taking back: every column is compared, guardians and fee types go too, 1,000 children take
  about a second instead of failing after two minutes.
- Seats: over capacity only with classes:manage, a full class at enrolment is an answer with
  the numbers, two approvals cannot share a seat, a promotion moves everybody or nobody.
- Screens: the waiting list can be filtered, all import texts in Arabic and English.
- Every writer of a name goes through the one function; numbers start at 0001 and are found
  with Arabic digits.

## [Unreleased] — Fix list

- **U5 — vice principal, exam officer, counselor (branch `feat/u5-roles`, on `feat/u4-areas`, 2027-01-02):**
  three roles the schools asked for: the vice principal (what the principal has,
  without message review, HR and audit), the exam officer (all exams and the whole
  question bank — not grading) and the counselor (a read-only guidance view — no
  health, no money, no concerns). Who may hand out which role is now a table (the
  school administrator grants the six working roles it could not before); a role
  that is not in the database answers 422 with its name and saves nothing; the
  inline role-name copies across the routes now share one list.

- **U4 — hide the areas a school does not use (branch `feat/u4-areas`, on `feat/u3-providers`, 2027-01-02):**
  one file lists the nine hideable areas and names everything that cannot be hidden;
  a hidden area is closed on the server (404 AREA_OFF, for every role), its pages
  say the school does not use it, and it disappears from the menu — while the
  wallets, the pickup people and the staff pages stay open, and nothing is deleted.
  Settings gains the Small start preset and refuses a hide that open payments or a
  waiting payroll run would interrupt.

- **U3 — e-mail through Resend, WhatsApp through Meta (branch `feat/u3-providers`, on `feat/u2-outbox`, 2027-01-02):**
  two real providers next to the simulation, each switchable only when its environment
  variables are set. E-mail carries an Idempotency-Key (a repeat within 24 hours sends
  nothing twice) and one HTML renderer that escapes everything. WhatsApp goes ONLY as
  an approved template — six of them in Arabic and English with the exact text to copy
  into Meta's form and the approved name per language; without it the message fails
  with TEMPLATE_MISSING and the screen says which one. The results come back to two
  signature-checked public routes (Meta HMAC, Resend svix) that store codes only:
  statuses move forward, an unknown row is settled by its callback data, a parent
  answering STOP ends their WhatsApp consent for every guardian on that phone.

- **U2 — one queue for everything that leaves the school (branch `feat/u2-outbox`, on `feat/u1-sign-in`, 2027-01-02):**
  broadcasts, reminders and test messages land in the outbox as QUEUED inside one
  transaction and the request answers at once — the school administrator no longer
  waits inside a slow provider. One sender claims rows with a guarded update, sends
  outside any transaction and retries only what certainly never arrived: no
  connection, or 429 with its Retry-After; a timeout or a broken answer becomes
  UNKNOWN (the family may have it — the screen says so before anybody sends again),
  4xx fails with a code. Every row carries a unique dedupe key, so the same reminder
  pressed twice sends once and the second press answers how many went out already.
  Phones leave as +967… or not at all. Rows expire when the day ends. Absence
  messages keep their own rules and send through the same queue, and a family counts
  as told only when a message really left.

- **U1 — two-step sign-in and one's own password (branch `feat/u1-sign-in`, on `main`, 2027-01-02):**
  /portal/security now carries the own password, the two-step set-up (a QR made on the
  server plus the key as text — only the right code switches it on), ten one-time
  recovery codes shown once and stored as hashes, switching off, and "sign out
  everywhere". A code counts once; wrong codes — app or recovery — count for the
  account from any claimed address: 5, then a 15-minute lock that even the right
  password does not lift early. The sign-in page answers "I don't have my phone" with
  a recovery code, on the same body and error codes the phone apps use. The school can
  require two-step sign-in for staff roles (empty at first; only somebody who has it
  themselves may switch the requirement on); people with a required role can sign in
  but land on the set-up page, and the APIs answer 403 MFA_SETUP_REQUIRED. Sessions
  end: a session version rides in the token, goes up on every password change,
  two-step change, reset and "sign out everywhere", and the own browser gets the new
  session at once. Staff set passwords and reset two-step sign-in under one rule
  (SUPER_ADMIN targets for SUPER_ADMINs, the admin family for SUPER_ADMIN or
  SCHOOL_ADMIN, everybody else for holders of users:update) — IT_SUPPORT can no
  longer set a school administrator's password. A lost phone is reset on the users
  page with a reason, with a notification to the person; the last administrator with
  no phone is covered by scripts/reset-mfa.ts.

- **STEP 4 — the whole story on an empty school found three live bugs (branch `feat/t5-undo`, 2027-01-02):**
  a fees file carrying one code for several grades died with 409 DUPLICATE (the commit
  created the fee type once per row) — it now looks up inside the transaction and
  creates only what is missing. The take-back's dependent discovery read the schema
  file, which the built server does not always carry — the preview then saw no
  dependents at all; it now reads Prisma.dmmf first (always present in the real
  runtime) and falls back to the schema file in tests. Two siblings inside one file
  did not share a guardian (the trial reads the school's guardians once, before the
  file existed) — the commit now merges guardians it created itself, by phone digits
  and folded name; guardians already in the school are still never linked without the
  screen's decision. The story itself: setup → 6 classes → 3 fees → 12 staff → 150-row
  students file (trial 140/2/8 → corrected → 148 imported) → re-import all exists →
  25 invoices → 28 attendance marks → the waiting list on the genuinely full class →
  take-back (95 students go, 53 stay with their invoices and attendance) → a student
  by hand gets FAYA-STU-149 → three Arabic-spelling searches hit.

- **T5 — taking an import back (branch `feat/t5-undo`, on `feat/t4-people`, 2027-01-02):**
  every finished import can be taken back from the import screen's Past imports list.
  The preview first lists, per row, what would go and what has to stay and why: a child
  with attendance, an invoice, a document or a corrected name stays, and a guardian a
  staying child still uses stays with it (children → links → guardians decided in that
  order). Rows the same import made go together; children who were in the school before
  the import are never touched. The confirmation carries the plan its preview showed;
  one Serializable transaction rebuilds the plan and answers 409 CHANGED with the fresh
  plan when anything moved between the two presses — nothing is deleted then. Two
  take-backs at the same moment: one wins, the other answers 409. The reason is stored
  on the import; the same permission as the kind's import; the same file imports again
  after a take-back (numbers still grow from what exists). The dependents of every
  model are discovered from the schema itself, plus the scalar FK columns that carry no
  relation. Fixes found on the way: the fees and guardians-kind commits recorded
  synthetic row ids in the import log — both now record the real row's id.

- **T4 — staff, students and guardians import (branch `feat/t4-people`, on `feat/t3-import`, 2027-01-02):**
  the import screen's three remaining kinds: staff (names, position, teacher yes/no,
  start date, department — an unknown department is a fault; no login is made), students
  (own numbers kept, the T1 next-number otherwise; the class found in the active year
  only by name or 5-A/5A shapes and placed through the T2 seat function — a full class
  faults the rows that do not fit; up to two guardians per row), and guardians added to
  existing children by student number. Identity: the same number with another name is a
  fault; the same folded name and date of birth with another number or twice in the file
  is maybe-the-same-child — staff decide per row, undecided rows are not imported.
  Guardians: the same phone and the same folded name is one person (siblings share);
  existing guardians are never linked without the screen's decision; a blocked guardian
  of the child refuses the row under any phone or name, no choice can lift it; the
  first guardian becomes main and emergency, custody stays NONE, never a second main.
  Speed: the guardians are read once into maps — 1000 students with ~750 guardians
  imported in ~4s measured (SQLite; PostgreSQL not run — none in the sandbox).

- **T3 — the import screen, with classes and fees (branch `feat/t3-import`, on `feat/t2-seats`, 2027-01-02):**
  /admin/import with five kinds and downloadable templates (each carries an EXAMPLE-ROW
  the import refuses); a CSV file or cells pasted from Excel/Sheets; ONE reader for the
  bytes (UTF-8 ±BOM, UTF-16, Windows-1256 fallback) and the shapes (quotes, embedded
  commas and breaks, delimiter detection, CRLF/LF, 2000 rows / 2 MB limits); values
  checked (three day-first date shapes with 30 February a fault, Arabic digits, gender
  words, the destroyed scientific-form phone, the lost leading zero fixed and reported,
  amounts ≤ 2 decimals); the trial run writes nothing and lists per-row new/exists/fault
  with line, column and what to do; faults download as CSV; the commit re-checks the
  counts in one Serializable transaction (409 CHANGED, nothing written), the same file
  twice is all "already there", two commits at once cannot both write, and nothing
  existing is ever overwritten; ImportJob/ImportItem remember kind, counts and hashes —
  never names (SCHEMA CHANGE pair); permissions per kind; no active year → refused with
  a sentence that says where to make one; the legacy import script is deleted and
  GO_LIVE_CHECKLIST.md points at the screen.

- **T2 — seat limits and a waiting list (branch `feat/t2-seats`, on `feat/t1-names`, 2027-01-02):** ONE
  function puts a child into a class and every writer goes through it (POST students,
  PUT students/[id], back to ACTIVE, admissions enroll, promote, and the T4 import later);
  a full class answers 409 CLASS_FULL with capacity and taken, and only classes:manage
  may pass overCapacity after the screen asks (logged with the numbers); two people taking
  the last seat cannot both get it (Serializable); the promotion counts the whole plan
  first (taken/coming/free per target class in the preview) and refuses to overfill;
  WAITING (قائمة الانتظار) is a real application status with waitingSince
  (SCHEMA CHANGE pair) and its allowed moves; approving with no free seat answers
  409 GRADE_FULL and the screen offers the waiting list; two classes with the same grade,
  section and year answer 409 DUPLICATE; the public form answers 422 for an unknown grade
  and an impossible date; the demo data carries one full grade and two waiting applications.

- **T1 — names, search and numbers (branch `feat/t1-names`, 2027-01-02):** Student and
  AdmissionApplication learn the four Arabic name parts (first and family required
  together; the server builds fullNameAr with single spaces — it stays the only display
  name); the new-student, edit-student and public application forms carry the parts, an
  enrolled application carries them over, and the edit form proposes a cautious split
  (عبد, أبو, بن, آل propose nothing); the five people models carry searchName — the
  folded names + the same without spaces — written ONLY through one function (a test
  reads the sources and fails on any route or seed write that skips it); the search folds
  case, harakat, shadda, tatweel, alef forms, ى/ي, ة/ه, ؤ/و, ئ/ي, a lone ء, Arabic digits
  and spaces, then every word must be found in any order (students, admissions, staff,
  finance, users, hr/salaries, message targets); SCHEMA CHANGE + the idempotent backfill
  script prisma/changes/2027-01-02-search-names.ts (counts only); student/staff/application
  numbers become "highest existing + 1" compared as a number, and the staff POST reruns
  through nextReference.


- **Review of M1 to M5 (branch `fix/m-review`, on `feat/m5-closing`, 2027-01-01):**
  twenty open points repaired. Families: a blocked guardian is told nothing, the
  family is told when its waiting payment request is closed, and staff reasons stay
  with the staff. Daily closing: every channel that holds money has to be counted
  (also "Office payment"), the screen has a field for the reason when sending back,
  the last person who counted cannot confirm, a payment saved at the same second is
  taken by the next closing, and a confirmed closing can be printed. Invoices: a
  discount of the whole amount is settled and not billed again; "Cancel or reduce"
  can take off a part; the outstanding sum adds up what each invoice owes; an
  invoice without a plan is late after its own due date, and the overdue filter
  finds it. Refunds: the screen says what the family really owes afterwards, and
  paying out needs the channel. Instalments: own dates, no parts of 0, the reason is
  kept. SCHEMA CHANGE: `Invoice.planReason` and `Closing.sentBackReason`, both in
  the two 2027-01-01 files of M4 and M5 (a copy that already
  ran those files on `feat/m5-closing` adds the two columns with `npx prisma db push`).

- **M5 — the daily closing (branch `feat/m5-closing`, on `feat/m4-instalments`, 2027-01-01):**
  a new "Daily closing" tab in Finance (finance staff only — families and teachers never
  see it): the person counts the money first (cash, the bank, card, online and each
  wallet), saves, and the server answers with the expected sums per channel and the
  differences, worked out in ONE Serializable transaction that claims every payment and
  every refund marked as paid that is in NO closing yet, up to this moment — nothing
  lands in two closings and nothing falls between two, also when somebody pays at the
  same second; the very first closing starts at the beginning of today in the school's
  time zone and the screen says once how many older payments stay without a closing;
  a difference needs a reason; finance:approve confirms or sends back with a reason —
  never the person who closed it; a sent-back closing takes new counts on the same
  payments (the old counts stay in the log as amounts); a confirmed closing never
  changes; a printed page with two signature lines and a CSV export through
  finance:export; the closing counts the families' payments and refunds only — not
  expenses and not the change money in the box (SCHEMA CHANGE: Closing + ClosingLine,
  Payment.closingId + Refund.closingId, no backfill).

- **M4 — instalments with their own due dates (branch `feat/m4-instalments`, on `feat/m3-credit-notes`, 2027-01-01):**
  a plan holds 2–12 parts summing exactly to the invoice's total (whole numbers, the
  last takes the rest, dates go up; SCHEMA CHANGE: new Instalment table); what is
  PAID of a part is never stored — net paid fills the oldest part first and credit
  notes take away from the last backwards (src/lib/instalments.ts, beside the money
  rule); finance:manage splits a new hand-written invoice, an existing open invoice
  or a whole fee generation (the same parts and dates for everyone) and can replace
  a plan while the invoice is open, with a reason, logged — the owed never changes;
  worked-out fields overdueAmount, nextDueDate, nextDueAmount (a day begins and
  ends in the school's time zone); the family's dueDate is the oldest OPEN
  instalment's date (or the invoice's own without a plan); fee reminders go by
  instalment — the open part and its date — with overdue reminders as their own
  choice on the reminders screen (an invoice past its date gets one at last);
  nothing is sent by itself and a blocked guardian is never a target; the family
  sees the plan under the invoice and the pay page offers the next open amount,
  changeable.

- **M3 — credit notes and one rule for what is owed (branch `feat/m3-credit-notes`, on `feat/m2-wallets`, 2027-01-01):**
  src/lib/invoice-money.ts holds the rule (net paid, owed, to give back, status) and
  every place that wrote "total − paid" or decided a status now goes through it —
  POST and GET finance, finance/statements, reports/finance, online-payments/intents
  and its confirm, portal/fees, portal/summary, reminders, the pay page, the admin
  student page and home page, invoiceOutstanding, finance-client and parent-fees;
  the APIs keep `paid`, `balance` becomes the owed amount and `credited`, `refunded`,
  `toGiveBack` are new (SCHEMA CHANGE: Invoice.credited/refunded, Refund payout
  columns, new CreditNote table — NO backfill, old paid refunds keep refunded 0);
  finance:manage asks for a credit note, somebody else with finance:approve decides
  (the asker and the accountant are refused), all approved notes never pass the
  invoice's total — re-read in the same transaction with a conditional update;
  "Cancel this invoice" asks for a note over everything not credited yet (nothing
  paid → CANCELLED, something paid → the screen says what to give back and the
  payout through the refunds that exist cancels it); an invoice that becomes
  CANCELLED or PAID closes the family's waiting payment requests in the same
  transaction and notifies them without staff notes; marking a refund PAID records
  who paid it out, when, method, wallet and reference and adds to invoice.refunded
  so the family owes it again ("After this refund, the family owes X again…"); a
  fully credited invoice no longer counts as billed in fee generation; the finance
  summary and admin home count invoiced minus credited and received minus given
  back; the statement shows credit notes as their own lines and its totals add up;
  a printed bilingual credit note (staff and family) with a verifiable QR code.

- **M2 — payment by wallet (branch `feat/m2-wallets`, on `fix/m1-billing-year`, 2027-01-01):**
  the school keeps its own wallet list beside the bank details (Setting row
  `finance.wallets`, ships empty, stable ids, SCHEMA CHANGE: Payment.walletName +
  PaymentIntent.walletName); WALLET joins POST finance and the payment intents with the
  wallet's name stored as it was on that day and copied onto the payment at
  confirmation; unknown or inactive wallets answer 422; a reference is required for
  WALLET and BANK_TRANSFER (staff too); the same reference twice answers 409
  DUPLICATE_REFERENCE with the earlier receipt number and staff may book it again with
  `sameTransfer` (logged) — a family's request is accepted quietly and finance sees the
  duplicate warning beside it; every method has a printed name on the receipt now
  (MANUAL and ONLINE had none) and the wallet shows with the school's number on the
  receipt, the lists, the statement, the family's pages and the pay page; the parent
  app learns the WALLET method label.

- **M1 — nobody is billed twice (branch `fix/m1-billing-year`, 2027-01-01):**
  invoices remember their school year (`academicYearId`, SCHEMA CHANGE with a
  backfill for old generated invoices); fee generation's already-billed read
  counts this year's invoices by year id (old invoices by issue date, last day
  included), so two presses at the year's edges or three presses at once bill
  each student once, and next year's fees sent early never block this year's;
  a cancelled invoice is billed again; a new fee type is the only one added;
  the hand-written invoice form gains a School year field (active year by
  default, clearable) and its numbering is counted inside the transaction with
  nextReference — six simultaneous saves all succeed with distinct numbers;
  amounts with more than two decimals are refused; the read-only script
  `prisma/changes/list-double-billed.ts` lists old double bills (numbers and
  amounts, no names).

- **Review of L1 to L4, open points repaired (branch `fix/l-review`, on `fix/l4-bus`, 2027-01-01):**
  - Danger sentences: all 27 of the review and 30 more are caught, Yemeni words,
    touching, threats, blackmail and requests for the child's photos included; 27
    sentences from schoolwork stay quiet. The list must still be approved by a
    person who works with children.
  - Bus: a blocked guardian whom the school had added as a pickup person before the
    block is no longer offered to the driver and is refused at the handover, by name
    (also with a word more or less) and by phone number. The record names the person
    who signed, never the child. Only the principal and roles with guardians:manage
    may allow a handover by phone. A record refused for good leaves the tablet's
    queue and the driver reads why.
  - Absence messages: they work on a PostgreSQL server in any time zone; the last
    message always matches the last status (corrections go out on the channel that
    told the family, "absent" goes out again after a correction, a message that never
    went out is called off); an approved absence stays EXCUSED when one record is
    saved; two people can save the same list at once; a teacher's counts are for the
    class on the screen.
  - Consents and settings: the paper form lets staff choose the guardian and every
    kind (WhatsApp too); the AI text says that voice recordings go out; the chat and
    the voice practice say at once why they are closed; the welfare work phone can be
    saved while a named account is closed; the WhatsApp test message and the
    broadcast preview know paper answers.

- **L4 — bus, handover and driver-screen fixes (branch `fix/l4-bus`, stacked on `fix/l3-assistant`, 2026-12-31):**
  the driver screen shows the child's pickup list (nobody preselected) with
  "Somebody else — the school allowed it by phone" below, sends the server's
  field name (driverKey — the old body was refused 422 every time) and keeps
  the record time on queued records; permanent refusals leave the queue with
  the reason shown, and two handovers at the same moment answer 201 + 409 —
  never 500. The allowing staff member is chosen from a server-provided
  list, re-checked server-side and notified; a typed name matching a blocked
  guardian (normalized, English and Arabic) is refused with the fixed driver
  text and the school is told, and blocked guardians cannot come back
  through the pickup-people form by name or phone. Trip times are four
  validated HH:MM windows on routes (the form and the list warn when they
  are missing). The ping log drops its per-position lines and caps the
  connect/refused lines per address per minute with no key parts. GET
  signatures scopes by the staff rule of GET /live (a principal-parent sees
  the school view). The driver screen shows Arabic names. The three FUT-era
  change files are replaced by one pair (2026-12-31-bus) generated by
  prisma migrate diff, verified on a database with rows (diff empty after).

- **L3 — AI helper voice and history fixes (branch `fix/l3-assistant`, stacked on `fix/l2-messages`; merges origin/fix/k6-assistant, 2026-12-31):**
  the voice recording and the pronunciation audio no longer leave the
  server before the checks — ONE gate (school switch, the child's AI
  consent, the daily limit) runs in all three assistant routes first. The
  daily limit actually works now (student id, pronunciation attempts
  counted, School.timezone day) and the student sees the specific reason
  ("switched off" / "needs your family's consent" / "come back tomorrow").
  A dangerous question asked earlier never reaches the AI company through
  the history — server and screen both strip dangerous turns and their
  answers — and the detector normalizes diacritics, elongation, alef/yeh/
  taa forms and quote styles before comparing, with photo-request keywords
  scoped to the body so homework photos stay quiet. The recorded mime type
  travels with every transcription, and the microphone permission is again
  portal-only (verified on the built server).

- **L2 — message review and absence-queue fixes (branch `fix/l2-messages`, stacked on `fix/l1-reports-consents`, 2026-12-31):**
  the reviewer's own messages are left out of every look and counted in the
  answer; the person search lists closed accounts marked closed and matches
  names case-insensitively in English and Arabic. The attendance save
  answers before any message is sent (the screen refreshes the counts), the
  sending claims each row PENDING→SENDING so two senders never double-send,
  and "Try again" takes back claims older than ten minutes; the notice
  write can no longer lose attendance on PostgreSQL (read-then-insert with
  ON CONFLICT DO NOTHING — no unique-key error caught inside the
  transaction). An approved absence stored as EXCUSED never announces the
  child absent; a same-day correction is a full bilingual sentence
  ("arrived late" / "تم تسجيل حضور … اليوم"); a teacher sees and re-sends
  only their own classes' counts; the dateless counts use School.timezone.

- **L1 — report and consent privacy fixes (branch `fix/l1-reports-consents`, 2026-12-31):**
  an officer or backup who is also the principal can never read a concern
  report about themselves (report, inbox and notification routing); concern
  reference numbers are random six-digit numbers; a teacher-parent concern
  is allowed by either the family or the staff rule; PUT settings validates
  the welfare people only when the request changes them and the page warns
  about closed accounts; consents are visible through one scope (all / own
  pupils / family / self) with the accountant and librarian refused, and
  the student's own view carries no guardian names or ids; paper entry for
  guardian kinds needs the guardian's row id so accountless guardians work.
- **K5 — bus, handover records, driver screen (branch `fix/k5-bus`, plan v3
  part B, 2026-12-31):** device keys become SHA-256 hashes with a separate
  expiring driver-tablet key; a per-child pickup list (unblocked guardians +
  school-added people) that the driver chooses from and the server checks —
  blocked guardians refused with the fixed text, phone-authorized handovers
  recorded with the staff member's name and told to the school at once;
  handover records unique per child+trip+direction (the first kept), 24-hour
  capture window; routes gain trip windows (families see positions only
  during a trip and 15 minutes fresh, else "not on a trip now" with no
  coordinates, and the nearest stop name); position retention (7 days);
  connect/refused audits instead of per-position spam; random seeded demo
  keys; rotate confirmations; the tablet queues failed records and resends.
- **K6 — AI chat, voice and pronunciation corrections (branch
  `fix/k6-assistant`, plan v3 part B, 2026-12-31):** a server-side
  danger-sign detector before anything reaches the provider (fixed kind
  answer, nothing stored beyond the audit shape); the child's name never
  goes to the provider; the AI helper needs the school's written-agreement
  switch AND the per-child K2 consent; the z-ai hidden paths removed; daily
  per-student and per-school limits and a recording-size check; the student
  portal alone allows the microphone and blob: media; the recorded type and
  the Arabic language hint travel with transcriptions; the voice question
  carries the conversation history.

- **K4 — absence messages (branch `safety/k4-absence-messages`, plan v3, 2026-12-31):**
  the family hears the same day that a child is absent. A record that becomes
  ABSENT today (in the school's time zone) queues one bilingual message per
  unblocked guardian — the unique key makes three saves or two simultaneous
  saves produce one — written inside the attendance transaction and sent
  after it, so attendance can never fail or wait. In-app for guardians with
  an account; WhatsApp only with the school's switch, the family's consent
  and a connected provider (the console provider says "not connected",
  never "sent"). A same-day correction reaches whoever was told, once. The
  attendance screen shows how many families were told and how many could
  not be reached, with "Try again" for failures. Templates and switches on
  the Settings page.

- **K3 — message review (branch `safety/k3-message-review`, plan v3, 2026-12-31):**
  the school can review messages, and everybody knows it. The school
  administrator and the principal (by role key, never "*" alone) may open a
  person's or a class's conversations for a period with a recorded reason of
  at least ten characters; every look is stored and listed to both roles and
  cannot be changed or deleted; reviewing is read-only and never marks a
  message as read; a reviewer cannot review their own conversations. Every
  message screen shows "The school can read these messages when it needs to."
  above the compose box, and a received message carries "Report this
  message" — it opens the concern form with the message attached; the
  welfare officer sees that one message's text and its sender, and the
  sender is never told. POST messages no longer writes the subject into the
  audit log.

- **K2 — consents (branch `safety/k2-consents`, plan v3, 2026-12-31):** the
  school asks, the family answers, and the system obeys. Five consent kinds
  (per child: photos inside / photos public / live-class recording; per
  guardian: WhatsApp / news and offers), versioned text, append-only answer
  rows, "not answered counts as no", guardians who disagree produce a NO,
  and a guardian blocked from any child loses the voice entirely. Every
  WhatsApp sender now goes through one gate that leaves out guardians who
  did not say yes (the preview says how many and why); SMS is untouched.
  Parent page: Permissions tab in the portal. Staff: consent state on the
  student page, paper entry for guardians:manage, school list with CSV
  export.

- **Report privacy (branch `fix/report-privacy`, on K2, 2026-12-31):** two
  faults in K1. (1) The start page of the staff area and the log page showed
  which child had filed a report, to every member of staff who opens them;
  rows about reports are now left out of both, old rows too, and new rows no
  longer hold the kind. (2) The welfare officer could not see which child a
  report was about or who filed it; the opened report now shows both. No
  database change.

- **K1 — concern reporting (branch `safety/k1-concerns`, plan v3, 2026-12-31):**
  a child, a parent or a staff member can report a concern; the school names
  a welfare officer and a backup on the Settings page, and only those two
  people (plus the principal for the reports routed away from a named
  person) can read them — decided on the server by identity, in one
  function, so no role or "*" inherits it. Reports from a child are never
  visible to parents or teachers, and the report text never reaches the
  audit log or the notifications. Inbox at /admin/concerns; form reachable
  from /safety and all three portal start pages.

- **S7 — last fixes from the review of S5 and S6 (branch
  `safety/s7-last-fixes`, stacked on S6, 2026-12-29):** (1) on PostgreSQL a
  click that lost the race at the last step answered "nothing was booked
  twice" but left a second receipt in the database: the refusal was returned
  inside the transaction, and Prisma commits a transaction that returns. Both
  payment routes now throw `RolledBack` (src/lib/seq.ts), so nothing stays
  behind. (2) A family no longer gets an invoice that still waits for approval
  in GET students/[id]. (3) The student page counts neither waiting nor
  cancelled invoices as owed, and shows the document buttons only for
  documents:manage. (4) On the admin home page the list of students at risk
  follows the staff roles, so an accountant who is also a parent no longer
  gets the whole school. Tests: tests/last-fixes-s7.test.ts (8, seven fail on
  S6). No schema change, no new package.

- **S6 — nine corrections to S1–S4 (branch `safety/s6-corrections`, stacked on
  S5, 2026-12-29):**
  - **1. The admin student page decides before it reads.** The page read the
    database itself and skipped S2/S4: a librarian, a health officer or an
    accountant got every guardian's phone and all invoices, and the block
    reason reached the browser for everybody. It now goes through the SAME
    `studentFieldAccess` function as GET students/[id] (new
    `src/lib/student-fields.ts`): a viewer outside `studentAccess` loads
    nothing and gets the ForbiddenScreen; the guardians, fees and documents
    cards render only for viewers who get that data; `blockedReason` is passed
    only for guardians:manage. The other 26 pages under `src/app/admin` were
    surveyed: every one gates on getFreshSession + its own permission; the only
    other page reading a record by id is `print/receipt/[id]` — a finance:read
    staff surface (receipt fields + the student's name; families use
    /portal/receipts/[id]/print), no change.
  - **2. A blocked guardian hears nothing about the child.** GET appointments
    hides the blocked child's meetings (a meeting without a child stays);
    PATCH appointments/[id] answers 403 to them and the counterpart notice
    skips them; PATCH permission-requests/[id] decides as usual but sends them
    no notice. All nine notification sites in src were swept once more — three
    already filtered blocked links (absence decision, discipline notice,
    homework grading), the appointments POST cannot attach a blocked child
    (getParentChildren gates it), messages stay a staff surface over the
    already-filtered contacts, invitations notify about the login link, and
    notify.ts is the generic helper whose callers apply the S2 rules.
  - **3. GET students/[id] is an allowlist.** Built by `studentFieldAccess`:
    the librarian gets id, student number, names, class, photo; the health
    officer adds birth date and gender; the accountant adds the main
    guardian's name and phone and the invoices; address, nationality, previous
    school, notes and the leaving fields only for students:update holders, the
    principal and the academic manager; a teacher of the class keeps birth
    date, gender and guardians, never notes or leaving fields; the family
    keeps what it had minus notes and leaving fields. The S4 table test now
    carries the fields per role, not just yes/no for the student.
  - **4. A teacher who is also a parent gets the family view only.** Invoices,
    guardian contacts and the students-list phone now ride on the STAFF roles
    (staffHasPermission) plus their own children (ownStudentIds) — the PARENT
    role on a staff account no longer opens the school.
  - **5. The dashboard's early-warning panel is scoped.** It uses the same
    loader as GET analytics/early-warning — a teacher sees their own classes,
    not the whole school.
  - **6. Discipline writing follows reading.** POST students/[id]/discipline
    refuses a teacher of another class (the same studentAccess gate).
  - **7. The Staff screen shows what still holds the leaver.** After Delete or
    after the form ends an employment, the affectedTeaching answer (homeroom
    classes, taught subjects with timetable slots) renders on the screen with
    a link to the timetable — the server already answered with it, now the
    screen shows it.
  - **8. The account closes only when the status changes to TERMINATED.**
    Saving the form again with the same TERMINATED status (fixing a phone,
    say) no longer closes an account an administrator reopened. The pre-repair
    leavers stay with prisma/changes/2026-12-28-leaver-accounts.ts (verified
    again on the demo database: lists 1 → --commit closes 1 → rerun lists 0).
  - **9. Demo logins and docs.** nurse@faya.school joined the demo logins
    list; the CHANGELOG/SECURITY/TRACKER lines that understated the
    librarian's allowlist and overstated how far the block reaches now say
    what the code does.

  Tests: tests/student-fields-s6.test.ts (the 13-role page table + the GET
  allowlist + the teacher-parent), tests/appointments-blocked-s6.test.ts,
  tests/discipline-access-s6.test.ts, tests/staff-s6.test.ts (S6.7 + S6.8),
  tests/demo-logins-s6.test.ts — 41 tests, of which 26 fail on
  `safety/s5-money` exactly on these faults (evidence recorded), plus the
  family-privacy sweep that now finds the appointments leak. Gates: tsc 0,
  lint 0 errors (40 warnings), jest 861/861 (108 suites), build ✓. No schema
  change, no new package.

- **S5 — nobody moves money alone, and a click counts once (branch
  `safety/s5-money`, stacked on S4, 2026-12-29):** an accountant could ask for
  a refund, approve it and mark it paid; the same person granted a 90 %
  discount alone; two refunds of the full amount on one payment were both
  approved; three quick clicks on "record payment" made two full payments on
  one invoice. New permission `finance:approve` for SCHOOL_ADMIN and
  SUPER_ADMIN — never the accountant (src/lib/rbac.ts). Refunds: approve/reject
  need finance:approve and the person who asked cannot decide, super
  administrator included; marking an approved refund paid stays finance:manage;
  the limit is checked again at the approval inside the same transaction (with
  a payment-row lock), so approved+paid refunds of a payment never pass its
  amount. Discounts: an invoice with a discount needs a reason and is saved as
  DRAFT ("waiting for approval"); somebody else with finance:approve approves
  it (ISSUED) or rejects it (CANCELLED) through the new PATCH
  finance/invoices/[id]; who and when is stored; the maker cannot decide; a
  discount can never exceed the sum of the lines; an invoice without a
  discount is ISSUED at once, as before. A DRAFT takes no payment and no
  payment request, is shown to no family and is in no total of what is owed —
  checked and fixed in the finance invoice list, online-payments/intents,
  finance/statements, portal/fees and the fee reminders (reports and the
  dashboard already left DRAFT out). Recording a payment (POST finance) and
  confirming a payment request re-read the state inside the transaction and
  change it only if it is still the same (conditional updates +
  nextReference for the numbers, as fee-structures/generate does) — the second
  click gets a clear answer and no second receipt. The Finance screen gains a
  "Waiting for approval" tab for finance:approve and hides every button the
  viewer may not use (the server refuses them too). Old invoices with a
  discount and old refunds stay as they are. SCHEMA CHANGE: Invoice gains
  discountReason/decidedById/decidedAt (prisma/changes/
  2026-12-29-invoice-approval.{sqlite,postgresql}.sql — the SQLite file tested
  on a copy of a database built from e3f76dc: columns added, 42 invoices / 13
  users / 40 students intact, old rows carry no approval data; PostgreSQL NOT
  run by the agent). Tests: tests/money-approval.test.ts (11) and
  tests/money-race.test.ts (3) — 11 fail on e3f76dc exactly on the faults
  (on single-connection SQLite the same-moment POST run is saved by
  receipt-number uniqueness, so it stays as the fixed-branch invariant; the
  deterministic double-booking evidence is the confirmations tests, which
  booked five and two payments on e3f76dc); tests/money-invoice-approval.test.ts
  (6) covers the new route, which does not exist on e3f76dc. Live trial on the
  demo school: accountant self-approval 403, super-administrator self-approval
  403, invoice maker 403, second refund over the payment 422, discount without
  a reason 422, DRAFT payment and payment request 409 DRAFT_INVOICE, five
  clicks booked exactly one payment (the busy clicks got the house 503 BUSY
  envelope on SQLite), family sees no DRAFT, parent/teacher/accountant normal
  work untouched. Gates: tsc 0, lint 0 errors (40 warnings), jest 820/820
  (103 suites), build ✓. No new package.
- **S4 — staff see only the students and the data their work needs (branch
  `safety/s4-own-classes`, stacked on S3, 2026-12-28):** studentAccess gave
  { all: true } to every staff role with the permission. Now, when the ONLY
  staff role holding the permission is TEACHER, the teacher reads the students
  of their own classes (homeroom or a subject they teach, in the class now or
  with an ACTIVE enrolment there) plus their own children; another staff role
  with the same permission counts as before. Field gating: GET students/[id]
  carries full guardian rows only for guardians:read, the main guardian's name
  and phone for a finance viewer without guardians:read, and nothing for
  others; invoices only for staff with finance:read and for the family; the
  students list gates the guardian phone the same way and now carries the
  photo URL (library/transport screens keep working — the librarian gets
  name, number, class and photo — the S6 field allowlist made this exact). Documents (GET
  students/[id]/documents and documents/[id]/file) are for documents:manage
  holders, the principal and the child's own family — not teachers (new
  src/lib/documents-access.ts; upload/delete stay behind documents:manage).
  The Roles screen now shows the REAL permission matrix from src/lib/rbac.ts,
  read-only, with a line saying so; PUT roles/[id] answers 409 for everyone —
  the server still reads permissions from the code, never from the database.
  Route survey (S4a): attendance/sessions, attendance/summary, finance,
  finance/refunds, finance/statements, online-payments/intents,
  print/receipt/[id], students, students/[id], students/[id]/discipline,
  students/[id]/documents, documents/[id]/file go through studentAccess (auto
  scoped); attendance/records/[id] already confined teachers to their own
  classes; attendance/absences needs attendance:approve (a teacher cannot
  call it); students/promote needs students:update (same); analytics
  attendance (+export), early-warning, grades feed/analytics, assignments,
  exams, report-cards, messages, appointments and the badge routes already
  scope teachers through getTeacherClassRoomIds or portfolioRights. Tests:
  tests/student-access-s4.test.ts — the 13-role table (own class / other
  class / own child per role), teacher+parent and teacher+accountant rows,
  librarian/accountant/family field rows, documents rows, roles rows; 8 fail
  on e3f76dc (TEACHER reads the other class; the librarian gets guardians and
  invoices; the teacher opens documents; PUT roles "saves"). Two tests that
  asserted the old contracts were updated on purpose (admin-rights role-edit
  now 409; the health teacher viewer now needs an employee). e2e
  roles-readonly.spec.ts EN+AR at 360 px.
- **S3 — health data is for the health officer only (branch
  `safety/s3-health`, stacked on S2, 2026-12-28):** every teacher, librarian
  and accountant could read the blood type from GET students/[id], and the
  medical note was open to everyone with students:update, with no record of
  who looked. New permissions `health:read` / `health:manage` and a new
  HEALTH_OFFICER role ("Health Officer / School Nurse" /
  "مسؤول الصحة / الممرض المدرسي") holding exactly dashboard:read,
  students:read, health:read, health:manage — rbac.ts + seed (demo user
  nurse@faya.school, demo data only) + prisma/changes/
  2026-12-28-health-officer.ts (adds role and permissions to an existing
  database, safe to run twice — verified on a copy of a database built from
  e3f76dc). canGrantRole gained a clear exception: a school administrator can
  hand this role to someone without holding the two health permissions
  themselves — the only two permissions with that exception. bloodType and
  medicalNotes left GET students/[id], the students list, the edit form and
  the general PUT (saving other data can never empty them); they move to
  their own card on the student page with their own route
  GET/PUT students/[id]/health — GET needs health:read and writes an audit
  line (who, when, which student, never the content), PUT needs
  health:manage. An admission officer may still type them once at
  registration and cannot read them back. Exports and prints never carried
  them (verified by search). Tests: tests/health-access.test.ts (6, four
  fail on e3f76dc — the blood type reaches TEACHER/LIBRARIAN/ACCOUNTANT) and
  tests/health-card.test.ts (4, route-only). e2e health-card.spec.ts walks
  the card at 360 px in English and Arabic (chromium) and proves a school
  administrator sees no card at all.
- **S2 — the school can block a guardian, and the S6 corrections closed the
  last three surfaces (the meetings list, the meeting notices and the
  permission-request notices) so the block reaches everywhere (branch
  `safety/s2-blocked-guardian`, stacked on S1, 2026-12-28):** custody (SOLE /
  JOINT / NONE) was only a note — a guardian with NONE still read the child.
  StudentGuardian gains `accessBlocked` (default false), `blockedReason`,
  `blockedAt`, `blockedById` (SCHEMA CHANGE: prisma/changes/
  2026-12-28-blocked-guardian.{sqlite,postgresql}.sql; fresh DB via
  `prisma db push`; the SQLite file was tested on a copy of a database built
  from e3f76dc — columns added, all 40 students and 41 links intact, every
  link starts unblocked; PostgreSQL NOT run by this agent). Blocking needs a
  reason (422 without one) and only changes what the switch changes — custody
  stays informational and NONE never blocks. `getParentChildren` in
  src/lib/portal.ts is the gate: the blocked child disappears from every
  parent surface with no message about a block; other children of the same
  guardian are untouched. Per-site decisions for the direct queries: fee /
  exam / homework reminders per child (blocked link dropped), event reminders
  and ALL_PARENTS broadcasts exclude a guardian only when EVERY child is
  blocked, absence decision, discipline notice and homework feedback notices
  drop the blocked link, teacher contacts exclude the guardian through the
  blocked child (an unblocked child in the same class still lists them), the
  admin contacts directory is unchanged (staff may talk to the guardian
  directly), permission-requests GET hides requests about the blocked child,
  reports/students CSV and integrations/channels counts unchanged (staff
  surfaces). An invitation, a sibling enrollment or joining guardian records
  never removes or inherits a block. On the student page,
  guardians-panel.tsx gains the "Block access" switch with a required reason
  (guardians:manage); guardians:read sees the "Access blocked" badge but not
  the reason; a line says clearly that custody is only a note; blocking and
  unblocking land in the audit log WITHOUT the reason. Tests:
  tests/blocked-guardian.test.ts (12) and tests/family-privacy.test.ts
  extended with a blocked-guardian sweep over every GET route (8) — 17 of the
  20 new tests fail on e3f76dc with the fault (child readable from 214 route
  calls, notices still sent); e2e/guardians-block.spec.ts walks the panel in
  English and Arabic at 360 px (chromium).
- **S1 — someone who leaves loses access the same day (branch
  `safety/s1-leavers`, 2026-12-28):** PUT/DELETE `staff/[id]` set the employee
  to TERMINATED but left the linked account open, so the person kept reading
  students for the rest of the 8-hour session. Now the termination closes the
  account in the same transaction (isActive false, calendar token cleared, push
  subscriptions deleted); an employee who is also a parent or student keeps the
  account but loses every staff role (only PARENT/STUDENT remain). The
  role-rules hold for terminations too: nobody ends their own employment and
  only a super administrator ends a super administrator's. Setting the person
  back to ACTIVE never reopens the account — an administrator does that on the
  Users screen. One fresh-session function (signature + account active +
  today's roles) now backs `guard()` and every page and layout, so a closed
  account is refused on every surface at once; only the sign-out route still
  reads the bare token. The calendar feed answers 404 for closed accounts.
  The termination answer lists the classes and timetable lessons that still
  have this teacher (reported, never reassigned).
  `prisma/changes/2026-12-28-leaver-accounts.ts` closes accounts left open
  before the repair — dry run by default, `--commit` to close, prints numbers
  and employee numbers only. Tests: `tests/staff-leaver-access.test.ts` (10,
  all fail on e3f76dc with the fault) and `tests/leaver-script.test.ts`.

- **Mobile P1 — last fixes before the phone test (branch `app/p1-last-fixes`,
  2026-12-27):** student app: (1) a hand-in on a slow connection could go out
  again after the student had left the exam and signed out, in the name of the
  next student on that phone. Nothing starts by itself any more once the exam
  screen is closed, and a hand-in stops when the signed-in session has changed.
  (2) A save sent an empty answer for every question not answered on the phone
  and so erased answers given on the website. A save now carries only what the
  server has not confirmed, and a hand-in only the answers this phone knows.
  (3) A typed answer with a space at the end counted as never saved. Four
  drawn-screen tests cover this, and all fail without the fixes.
  TESTING.md: no `--accept-data-loss`, a check of the demo address before the
  database commands, and steps 5.8 and 5.10 corrected. parent-app:
  react-test-renderer is a dev package. Missing: nothing has run on a real
  phone.
- **Mobile N3 — build guard, Arabic launcher names, guide, install check, Pay screen (branch `app/n3-build-and-guide`,
  2026-12-26):** an app.config.js in each app now repeats the release guard of
  resolveApiBaseUrl while Expo evaluates the config: `expo export`, release
  variants of `expo run:android/ios` and EAS Build evaluate it with
  NODE_ENV=production and throw on a missing or non-https EXPO_PUBLIC_API_URL
  (development keeps http and localhost; the quoted Expo lines sit in the
  file headers). Proven in both apps: export refuses the missing and the
  http address, exports the https one; `expo start` boots with the LAN
  address. Arabic launcher names for Arabic phones ride on app.json
  `locales`: Android values-b+ar/strings.xml and iOS
  ar.lproj/InfoPlist.strings (prebuild-proven; Expo Go shows its own name).
  TESTING.md: step 1 sets DATABASE_URL/AUTH_SECRET/FAYA_DEMO_LOGINS with
  window-only PowerShell lines at a demo database OUTSIDE the repo; the
  "ask the agent" placeholders became real website steps that were run on
  the demo server; three new checklist items (change answer and return,
  two students one phone, session ends on Meetings). The lockfile install
  check left `npm test` as `npm run check:install` (it needs the
  internet). The Pay screen no longer offers DRAFT invoices to parents —
  one line, like the parent total, with a test that fails before it.
  Missing: nothing has run on a real phone, an EAS build or a local
  Gradle/Xcode build.
- **Mobile N2 — every screen ends the session cleanly (branch `app/n2-screens`,
  2026-12-26):** the three crashing parent screens (Meetings, New message,
  Message detail) had their sign-in redirects standing ABOVE other hooks —
  when the session ended they threw "Rendered fewer hooks than expected";
  the guards now sit below the last hook of each screen, as the student app
  does. The every-screen audit (drawn with react-test-renderer) found five
  more screens with NO redirect of their own — the four parent tab screens
  and five student tab screens — they carry the guards too. useResource
  (both apps) now derives the view at render time: the old child's/person's
  figures can no longer flash for one frame under the new name when the
  child, the person or the page changes. 27 drawn-screen tests + 2
  stale-data probes that fail on 6771398. Missing: nothing has run on a
  real phone.
- **Mobile N1 — exam answers repair (branch `app/n1-exam-answers`,
  2026-12-26):** the on-phone exam copy was written one change behind
  (answersRef updated on the next render) and always won over the server, so
  an older answer came back after leaving and re-opening and was handed in;
  it carried no student, so on a shared phone the next student saw and handed
  in the last student's answers; nothing retried itself; and any 404 at
  hand-in read as handed in even on the first try. Now the copy is keyed by
  the server's attemptId (no attemptId → no copy), holds only unconfirmed
  answers against a confirmed map (like the website), is written from the
  newest answers, pruned on save success, and is written + the waiting save
  sent when the screen closes; saves retry by themselves with growing pauses
  up to 30 s (at once when the app returns to the front); hand-ins retry
  every few seconds for connection/timeout/5xx and after time runs out, with
  the screen saying so; other refusals stop the auto-retry; a first-try 404
  asks GET attempt before claiming anything; sign-out and another person's
  sign-in wipe every copy on the phone (owner marker), a session end keeps
  the same student's copy, legacy `examId:attemptNo` keys are deleted. 22
  new tests incl. 13 drawn-screen tests (10 fail on 6771398 for the repaired
  reasons; react-test-renderer 19.3.0 is the single new devDependency).
  Missing: nothing has run on a real phone.
- **Mobile M6 — ready-to-try pass (branch `app/m6-ready-to-try`,
  2026-12-26):** Fees in the parent app: CANCELLED and DRAFT invoices are left
  out of the outstanding total (unit-tested) and both words now have their
  English/Arabic chips; the home screen shows the same amount because the
  portal/summary parent view also skips DRAFT invoices now (one-word change,
  server-tested: 700 → 500 with a DRAFT invoice present). "SAR" is gone —
  amounts are plain numbers like the website. Icons: the Expo defaults were
  replaced with the FAYA mark rasterized from public/brand/logo/*.svg
  (icon 1024, Android foreground/background/monochrome, splash asset,
  favicon — scripts/render_faya_icons.py); the two apps are told apart by
  name in English and Arabic (already the case). `mobile/TESTING.md` walks a
  Windows + PowerShell user through the demo server, the LAN address, Expo Go
  (store build 58.0.5 supports SDK 58) and the full phone checklist.
  Missing: nothing has run on a real phone; the branded splash screen needs
  the `expo-splash-screen` package — your decision; store app IDs and
  accounts intentionally not touched.
- **Mobile M5 — server gaps closed (branch `app/m5-server-gaps`,
  2026-12-26):** (1) a teacher who is also a parent got the teacher view in
  the parent app and saw no children: `GET /portal/summary` and
  `GET /messages/contacts` now take `?as=parent` / `?as=student`, allowed
  only when the session really has that role (403 otherwise, 422 for unknown
  values); without the parameter every answer is unchanged; both apps always
  send their own. (2) Homework: changing only the text wiped the handed-in
  file — the submission now keeps the file unless a new one is sent or the
  student removes it with `removeFile=1`; empty text with a kept file is
  valid; old files are never deleted from the disk; the website dialog and
  the student app show the current file with Remove / Keep buttons.
  Tests: 13 new server tests (teacher-parent views, file preservation —
  9 of them fail on the old code) + `e2e/homework-file-keep.spec.ts`
  (chromium, EN + AR): hand in text and a file, change the text, the file is
  still there. Missing: nothing run on a phone; canMessage untouched.
- **Mobile M4 — phone-network repairs (branch `app/m4-phone-network`,
  2026-12-26):** (1) homework file upload: Expo 58's global fetch converts
  FormData in JS and refused the RN `{ uri, name, type }` part with
  "Unsupported FormDataPart implementation"; the part is now
  `{ bytes(), name, type }` with the bytes read from the picked file via
  `fetch(file://…)` — supported natively on Android
  (OkHttpFileUrlInterceptor.kt) and iOS (URLSession) — no new package;
  tests run the REAL installed converter (convertFormData.ts) and fail on
  the old shape. (2) `credentials: 'omit'` on every request so the phone's
  own cookie store cannot inject a stale session: verified in the installed
  native code that the manual `Cookie` header is still sent and the response
  `Set-Cookie` still readable on BOTH platforms (iOS ExpoURLSessionTask.swift
  httpShouldHandleCookies=false + JS headers applied after; Android
  NativeRequest.kt CookieJar.NO_COOKIES; fetch.ts defaults to 'include' so
  every call passes 'omit'). (3) `resolveApiBaseUrl` release guard: a
  release build without https EXPO_PUBLIC_API_URL refuses the server calls
  with a clear message (dev keeps localhost) — the check runs when the app
  asks the server, not at boot; N3's app.config.js guard refuses the
  wrongly configured build itself. (4) the parent app ends the session
  on every screen (Fees, Absences, Meetings, New message, Message detail)
  like the student app. Missing: nothing has run on a real phone; the
  native cookie checks are code reads, not device runs.
- **Mobile M3 — exam-taking engine repair (branch `app/m3-exams`,
  2026-12-26):** take.tsx marked the exam handed in before the last save (the
  save early-returned, so the last typed answer never reached the server) and
  the hand-in POST carried no answers. Now `POST /attempt/submit` carries
  `{ answers }` (the server already accepted it), a failed hand-in keeps the
  answers and retries, and a repeat hand-in answering 404 shows handed-in;
  the autosave moved into pure `src/lib/exam-autosave.ts` whose save consumes
  the dirty flag (the old persistAnswers never effectively cleared it — it
  re-saved about every second until the end); `buildSavePayload` includes
  empty answers so erasing reaches the server; unconfirmed answers persist
  on the phone under `examId:attemptNo` (`src/lib/exam-draft.ts` +
  AsyncStorage), restored after restart, deleted after hand-in and at
  sign-out; foreground re-reads the server clock; the exam detail shows
  closesAt and "attempt N of max" and hides Start with dedicated
  EXAM_CLOSED / NO_ATTEMPTS_LEFT words (EN+AR). Tests: 13 new
  (exam-submit, exam-autosave with fake timers, exam-draft) that fail on the
  old code. Missing: nothing has run on a real phone.
- **Mobile M2 — shared-phone data leak closed (branch `app/m2-clear-data`,
  2026-12-26):** `useResource` keeps its old data and the hoisted providers
  survived sign-out, so the next person on a shared phone saw the previous
  person's name, grades, fees and messages, and child A's figures stayed
  under child B's name in parent Fees/Absences. New pure
  `src/lib/resource-core.ts` (7 unit tests per app that fail on the old
  hook): every fetch carries a view key (person id + child + months + box +
  filter) and a request token. Sign-out, 401 session end and another
  person's sign-in clear all providers; child/months/box/filter changes
  reset; answers for a previous view are discarded; a failed refresh keeps
  old data only for the same view, flagged `stale`, with a bilingual
  "could not update" line (`StaleNotice`) on every data screen. Missing:
  not yet exercised on a real shared phone.
- **Mobile M1 — install repair (branch `app/m1-install`, 2026-12-26):** `npm ci`
  now works in mobile/parent-app and mobile/student-app without
  `--legacy-peer-deps`: the stale lock files were re-resolved against the
  current dependency graph and the manifests declare react-dom 19.3.0,
  react-native-reanimated 4.7.1, react-native-worklets 0.13.3 and expo-font
  (Expo's own doctor asked for it); the SDK-58-invalid top-level `splash` key
  is gone from both app.json; new lockfile-sync Jest suites (3 per app) fail
  on the old lock files and pass now; expo-doctor 20/20 in both apps; `expo
  export --platform android` succeeds in both (output not committed);
  READMEs match the code (10/125 and 14/197 tests, exam + report-card
  screens, install steps). Missing: `expo-splash-screen` (branded splash) is
  not installed — needs your decision; nothing has run on a phone or
  emulator.
- **Last fixes before the merge (branch `fix/tests-keep-uploads`):** running
  the tests deleted every `pf-*` file in `.data/uploads`, real portfolio files
  included. Every database test now runs in its throwaway folder
  (tests/helpers/test-db.ts), so no test reads, writes or deletes the uploads
  of the computer it runs on. /admin/lesson-plans opens the whole plan (steps,
  materials, homework, notes), not only two lines of goals, and its date
  filter answers 422 for a date that does not exist. Tests: 2 new in
  tests/test-uploads.test.ts. No schema change, no database command, no new
  package. The new part of the plan list has no browser test yet.
- **Database commands for D1–D4 (both SQLite and PostgreSQL, in one place):**
  a fresh database → `npx prisma db push`, then `npx prisma generate`. A
  database that applied the older 2026-12-25 change files → the same
  `npx prisma db push` (D2 drops PracticeQuizAttempt's learned/answer
  columns; D4 replaces the LessonPlan unique index with the 4-column one and
  enforces PortfolioComment.author RESTRICT — pass `--accept-data-loss` if
  asked), then `npx prisma generate`. Databases that cannot run db push use
  the edited change files: `npx prisma db execute --file
  prisma/changes/2026-12-25-<name>.sqlite|.postgresql.sql --schema
  prisma/schema.prisma`. No raw SQL is used by the application. Verified:
  `npx prisma migrate diff` from a database built with main's schema plus the
  three change files to prisma/schema.prisma reports "No difference detected."
  on SQLite.
- **D4 — the small lesson-plan corrections (branch `glm/d4-lesson-plans-small`):**
  Edit → Update works without picking a class first (the card takes the
  class/subject from the plan being edited); Delete asks first; class and
  subject names render in Arabic in Arabic; a second plan for the same day
  answers PLAN_EXISTS in plain words. The unique rule is now class, subject,
  date AND teacher, so a new teacher of a class can plan a day the old
  teacher planned. The admin area gains the read list /admin/lesson-plans
  with class and date filters. One shared date helper (dateString) guards
  lesson plans and the portfolio: 2026-13-45 answers 422 and 31 February is
  no longer saved as 3 March. .gitignore ignores .data/uploads except the
  tracked seed documents, and the suites sweep the pf-* files they write.
  Attendance analytics lists the active year's classes, and older ones only
  with a session inside the chosen days. promote-dialog drops a class-list
  answer for a year that is no longer chosen. Tests: 7 Jest (all 7 fail on
  the old code) + 4 browser tests EN+AR on desktop and mobile; full e2e
  213/0/3. Gates: tsc clean, lint 0 errors (40 warnings), jest 722/722
  (89 suites), build ✓. PostgreSQL not run in the sandbox.
- **D3 — badges follow the portfolio rule, families see comments, 3,000-student
  sync (branch `glm/d3-badges-portfolio`):** reading a student's badges goes
  through portfolioRights like the portfolio (accountant, librarian,
  admissions officer and a teacher of another class are refused; the student,
  the guardian, the own teacher and an admin may read). The badge catalog is
  open to portal admins and TEACHERs — a teacher who is also a parent can
  give badges again. A principal awards and takes back badges by the API and
  now has the buttons on admin/achievements — and nothing they may not do.
  Students and parents see the comments on portfolio items with author and
  date; the student edits and deletes their own items (delete asks first);
  deleting an item removes its file, but only a safe pf-name, and a missing
  file never blocks. The admin portfolio tab loses its dead add form and
  gains the comments with a box to add one. syncSchoolBadges scopes by the
  school instead of a 3,000-id list — no more "Query parameter limit
  exceeded" on SQLite. Tests: 11 Jest (6 fail on the old code) + 4 browser
  tests EN+AR on desktop and mobile (8/8). Gates: tsc clean, lint 0 errors
  (40 warnings), jest 715/715 (88 suites), build ✓. No schema change, no
  database command, no new package. PostgreSQL not run in the sandbox.
- **D2 — a quiz is handed in once (branch `glm/d2-practice-quiz`):**
  handInAgain is gone — it let a student hand in the same quiz twice and
  count all five wrong answers learned. Every second hand-in answers 409
  QUIZ_ALREADY_SUBMITTED and changes nothing. The `learned` and `answer`
  columns are removed from PracticeQuizAttempt (schema.prisma and both
  2026-12-25-practice-attempts files edited in place; `npx prisma db push` +
  `npx prisma generate` on both SQLite and PostgreSQL), and the 1/3/7-day
  ladder now derives learned purely from the saved attempts. The submit
  transaction runs inside nextReference and the P2034/P2002 catch is removed,
  so on PostgreSQL many students handing in at the same moment are all saved.
  The card answers "already handed in" bilingually and offers a New-quiz
  button. Tests: c6 suite rewritten (25 and 60 students at the same moment
  all saved; second hand-in 409 with rows unchanged), e2e EN+AR on desktop
  and mobile press Check answers again and get the real 409. Old code fails
  5 of the 7 c6 tests. Gates: tsc clean, lint 0 errors (40 warnings), jest
  704/704 (87 suites), build ✓, browser 12/12 (chromium + mobile).
  PostgreSQL not run in the sandbox — reviewer to repeat the 25/40/60 run.
- **D1 — timetable suggestion clashes (branch `glm/d1-timetable-clashes`):**
  the suggestion could book the same teacher, class or room twice — the
  reviewer's full week placed 180/180 with 20 clashes and saving was refused
  with TIMETABLE_CLASH. The reviewed patch fixes findHome in
  src/lib/timetable-suggest.ts: the lifted lesson takes its new place BEFORE
  the chain searches on (no later move can steal it), lessons already moved
  in a chain are never moved again, and teachers/rooms held by classes that
  are not being planned are treated as walls; repair runs in two rounds
  (strict subject-day rule first). One independent clash checker
  (tests/helpers/timetable-clashes.ts) guards every suggestion: the full
  week 6×6 (180/180, zero clashes, deterministic, subject-day rule), 240
  made-up schools from a fixed seed (120 with unplanned classes), and the
  full week through the API — suggest, then save exactly what came back,
  200. All three D1 tests fail on the old code. Gates: tsc clean, lint 0
  errors (40 warnings), jest 703/703 (87 suites), build ✓. No schema change,
  no database command, no new package.
- **C8 — lesson plans (branch `glm/c8-lesson-plans`):** the teacher's lesson
  preparation lands as rule-generated scaffolding, not AI (FUT-05's lesson
  planning, delivered without any model). New LessonPlan table — one plan per
  class-subject-day, goals/steps/materials/homework/notes, the date stored as
  UTC midnight of the calendar date (new change files
  2026-12-25-lesson-plans.{sqlite,postgresql}.sql). The draft starts from the
  timetable and the class's course lessons (weekday via getUTCDay, latest
  courses with their lessons). Plans are authored by the lesson's teacher
  only; opening, editing and deleting are the plan's teacher or a portal
  admin — everyone else 403; PATCH keeps the owner; mutations audit-logged.
  Bilingual TeacherLessonPlansCard on the teacher portal. Tests: 6 Jest (the
  routes do not exist on the old code), the family-privacy sweep covers the
  new [id] route, e2e EN+AR. Gates: tsc clean, lint 0 errors (40 warnings),
  jest 700/700 (85 suites), build ✓.
- **C7 — the teacher coach only coaches what the viewer teaches (branch
  `glm/c7-teacher-coach`):** FUT-04's teacher coaching is scoped per subject —
  the route builds the allowed subject set per class (the teacher's own
  classSubjects, or every subject of a homeroom class) and the card's weakest
  subjects and the suggested step never name a subject outside it. Each shown
  weak subject names its review content: the student's lowest-scored graded
  assignment, else the lowest-scored PUBLISHED exam that graded it, else
  nothing ("Review first" / "ابدأ المراجعة بـ"). Tests: 5 Jest (all fail on
  the old code), e2e EN+AR (chromium + mobile). Gates: tsc clean, lint 0
  errors (40 warnings), jest 694/694 (84 suites), build ✓.
- **C6 — practice quiz spaced repetition (branch `glm/c6-practice-quiz`):**
  FUT-05's spaced repetition across attempts, delivered. The 1/3/7-day ladder
  replaces the wrong-first selection: wrong comes back after 1 day, a right
  one after 3, the next right one after 7, then the question is learned; a
  wrong answer restarts at 1 day. Only questions whose day has come are shown,
  even when that makes the quiz shorter. The signed quiz token carries a quiz
  id; every attempt row stores it and (quizId, questionId) is UNIQUE — a plain
  second hand-in answers 409, handing the same quiz in again with the answers
  it showed marks it learned, a third hand-in answers 409, two submissions at
  the same moment take turns (one 200, one 409). SCHEMA CHANGE: the two
  2026-12-25 practice-attempts change files edited in place (quizId, answer,
  learned + the unique index). Bilingual empty-quiz message explains the
  repeat days. Tests: 6 Jest (all fail on the old code), the spaced suite
  rewritten, e2e EN+AR (chromium + mobile). Gates: tsc clean, lint 0 errors
  (40 warnings), jest 689/689 (83 suites), build ✓.
- **C5 — portfolio (branch `glm/c5-portfolio`):** one access helper,
  src/lib/portfolio-access.ts, now guards EVERY portfolio surface — the list,
  the item, the comments and the file: students read their own shelf, add
  work and change/delete only what they added; approved guardians read
  (ownStudentIds); teachers of the student's CURRENT class read, add, comment
  and change/delete only what they added; hasPortalAdminRole reads, comments
  and deletes; everyone else — even holding students:read (accountant,
  librarian, admissions officer) — is refused. Students CAN add work now
  (title + note, old code: 403). The free link field is replaced by a file:
  same types and 10 MB limit as homework, a server-made stored name
  (pf-*.ext) that is NEVER sent to a screen, and a protected download like
  the homework one (safe-name check, containment, audit). New comments
  surface (GET/POST …/comments): readers read, teachers of the current class
  and portal admins comment. SCHEMA CHANGE: PortfolioItem.url → fileUrl/
  fileName, new PortfolioComment table — the two 2026-12-25 badges-portfolios
  files are NOT in origin/main, so they were edited in place (both dialects);
  fresh DB via prisma db push, existing via those files, then prisma
  generate. Screens: the student portal card gains an Add-work form, the
  admin portfolio manager swaps the link box for a file input, and a new
  TeacherPortfolioCard reads/adds/comments for the teacher's own students.
  Tests: tests/portfolio-c5.test.ts (8) + the family-privacy additions all
  fail on the old code; tests/portfolio.test.ts updated. Browser test in
  English and Arabic (student adds work; teacher comments). Gates: tsc clean,
  lint 0 errors (40 warnings, baseline), jest 679/679 (82 suites), build ✓.
  PostgreSQL NOT run by the agent.
- **C4 — badges (branch `glm/c4-badges`):** (1) rbac.ts is back to
  origin/main's version and portfolio:manage is removed everywhere (the
  portfolio routes temporarily answer on academic:manage until C5 replaces
  their access model). (2) Who may give and take back a badge:
  hasPortalAdminRole and a teacher whose getTeacherClassRoomIds includes the
  student's CURRENT class — teachers used to get 403; a bilingual
  TeacherBadgesCard in the teacher portal gives and takes back for their own
  students. (3) A badge given by hand REQUIRES a reason (422 without one; the
  award dialogs disable the button until there is a reason). (4) Taking a
  badge back no longer deletes the row: StudentBadge gains revokedAt/
  revokedById (SCHEMA CHANGE — the two 2026-12-25 badges-portfolios files are
  NOT in origin/main so they were edited in place, and the stray
  StudentBadge_studentId_idx line was removed because the index is not in the
  schema; fresh databases via prisma db push, existing ones via the updated
  files, then prisma generate), the sync never re-awards a taken-back badge,
  and a hand award revives the kept row. (5) Null descriptions are accepted
  when creating a badge (the screen sends null; the old code answered 422).
  (6) One day of attendance is no longer enough for a 95% badge: attendance
  needs ≥ 20 counted records and grades ≥ 3 marks (MIN_ATTENDANCE_DAYS /
  MIN_GRADE_MARKS) — below that the stat is null. (7) Families cannot list
  badge definitions or holder counts (students and parents get 403) and
  never see a taken-back badge. Tests: 6 new Jest tests, ALL failing on the
  old code; tests/badges.test.ts updated to the new contract; browser test
  presses Award/Revoke on the teacher card in English and Arabic and the
  admin award dialog in both languages. Gates: tsc clean, lint 0 errors (40
  warnings, baseline), jest 663/663 (81 suites), build ✓. Database commands:
  new DB: rm dev.db && npx prisma db push && npm run seed; existing SQLite:
  npx prisma db execute --file prisma/changes/2026-12-25-badges-portfolios.sqlite.sql
  --schema prisma/schema.prisma; existing PostgreSQL: the .postgresql.sql
  variant; then npx prisma generate. PostgreSQL itself was NOT run by the
  agent.
- **C3 — attendance analytics (branch `glm/c3-attendance-analytics`):** (1)
  All raw SQL removed — the analytics failed on PostgreSQL ('relation
  "attendancerecord" does not exist') because the queries used unquoted
  table names. The rewrite loads SUBMITTED sessions with
  attendanceSession.findMany (id, classRoomId, date) and counts with TWO
  Prisma groupBy queries — attendanceRecord.groupBy on sessionId+status and
  a second on studentId+status — so SQLite and PostgreSQL run the same code
  (PostgreSQL itself was NOT run by the agent; the reviewer said they will
  run it). (2) Dates are now handled in the server's LOCAL time, the same
  convention attendance/sessions saves with: period limits built with
  `new Date(year, month-1, day)`, weekdays/months read with getDay()/
  getMonth(), previousPeriod walking local days, and the API/screen defaults
  using toDateString instead of toISOString — Sunday 1 November no longer
  shows as Saturday in October with an empty day on a Yemen-time server.
  (3) A class with no records is listed as "no data" (null) instead of
  missing from the table. (4) When the previous period has no sessions, the
  payload reports previousSessions: 0 and the rising-absences watchlist is
  empty, with a bilingual explanation line on both screens. (5) Teachers
  could not open /admin, so the analytics now also live in the teacher
  portal: the bilingual TeacherAttendanceAnalyticsCard in the overview
  (Show button, rate vs previous period, per-class table, watchlists),
  server-scoped to the teacher's own classes, no class filter, no CSV
  export (teachers hold attendance:read but not attendance:export).
  Tests: 4 new Jest tests run under TZ=Asia/Aden AND TZ=UTC (attendance
  taken through the API; 3 fail on the old code under Aden — including the
  Sunday test, which the old code passes only because a UTC server masks
  the bug), 9 existing analytics tests still pass, and a browser test
  presses Show on the teacher card and the admin tab in English and Arabic.
  Gates: tsc clean, lint 0 errors (40 warnings, baseline), jest 657/657
  (80 suites), build ✓. No schema change, no database command, no new
  package. NOT verified on PostgreSQL (see above).
- **C2 — timetable rules (branch `glm/c2-timetable-rules`):** the suggest
  engine gains a fixed-order repair step and the subject-day rule, and the
  screen keeps rooms. (1) A solvable full week used to leave lessons out (6
  classes, 6 teachers, 30 lessons each: 150 of 180 placed) — the repair step
  walks unplaced lessons in fixed order and frees a slot by displacing the
  placed lesson that blocks it, which looks for its own home in a bounded
  chain (at most one displacement per target) until one lands free; the case
  now places 180/180 deterministically in ~20k of the 100k step budget.
  (2) A subject is never put twice on one day while another day has a free
  time for it (days without the subject are tried first; holds for the main
  pass and the repair). (3) Lesson times that overlap or repeat are refused
  with 422 by the API and rejected on the spot by the screen; "Add a time"
  adds the NEXT free time (10-minute break after the latest end, same
  duration) instead of repeating 11:00. (4) 0 lessons a week means 0 — an
  empty box means the weeklyHours default (parseInt used to turn 0 into the
  default). (5) Each subject row has a room box prefilled from the subject's
  present lessons, so saving keeps rooms instead of erasing them. (6) Lessons
  of classes from academic years that are not active are ignored in suggest,
  save-suggestion and the manual add. Tests: 6 new Jest tests (5 failing on
  the old code) + browser test in English and Arabic (rooms prefilled and
  surviving the save, 0-means-0, next free time, overlap toast). Gates: tsc
  clean, lint 0 errors (40 warnings, baseline), jest 653/653 (79 suites),
  build ✓. No schema change, no database command, no new package.
- **C1 — timetable save fixes (branch `glm/c1-timetable-save`):** four review
  corrections to the FUT-08 timetable screens. (1) Saving a suggestion never
  worked: suggest answers `room: null` and the screen posts the slots back
  untouched, but save-suggestion's zod schema refused null with 422 — null is
  now accepted. (2) An empty suggestion answered 200 and deleted the chosen
  classes' whole timetable — it is now refused with 422 and the screen disables
  the Save button while the suggestion placed no lessons; when some lessons
  could not be placed, staff confirm exactly how many will be missing before
  the timetable is replaced (bilingual dialog). (3) Two saves at the same
  moment could both succeed on PostgreSQL — the whole save (and the manual
  POST /api/v1/timetable add) now run inside a Serializable transaction
  wrapped in `nextReference` from `src/lib/seq.ts`, so the loser sees the
  winner's slots and answers 409. (4) Older bug in the manual add:
  `findConflict` received rows without `teacherId` (it stayed nested under
  `classSubject`), so a teacher could be booked in two classes at the same
  time — rows now carry `teacherId` from the class subject. Tests: 4 new
  Jest tests on a throwaway database, 3 of them failing on the old code (the
  concurrency one passes on SQLite because SQLite serializes writes anyway;
  it guards the Serializable wiring). Browser test `e2e/timetable-suggest-save.spec.ts`
  presses Suggest and Save suggestion in English and Arabic, forces unplaced
  lessons and confirms the missing-lessons dialog. Gates: tsc clean, lint
  0 errors (40 warnings, baseline), jest 647/647 (78 suites), build ✓.
  No schema change, no database command, no new package.
- **Learning helpers, batch 2 (FUT-05 batch 2 + FUT-04 batch 2, task 16):**
  two deterministic upgrades to the assistant, still with no model calls (the
  app holds no LLM credentials). (1) The practice quiz now learns: every graded
  answer is stored in a new PracticeQuizAttempt table (one row per question per
  submission; schema change — fresh databases via `prisma db push`, existing
  ones via prisma/changes/2026-12-25-practice-attempts(.sqlite/.postgresql).sql),
  and selection uses that memory — questions the student got WRONG last time
  come back to the front (still interleaved weak-subject first), never-attempted
  questions follow, and the mastered ones wait at the end; without a history
  the batch-1 behaviour is unchanged. The chosen quiz is ordered easy → medium
  → hard by a stable sort (unknown difficulty counts as medium), so it ramps up
  instead of bouncing, and the response reports how many questions are being
  re-asked (reviewCount). (2) A teacher-facing coach: GET
  /api/v1/assistant/teacher-coach (TEACHER only, scoped to the classes they
  teach through homeroom + class-subject, staff without an employee profile
  and families 403) evaluates their students with the FUT-06 signals and
  details the highest-risk ones (capped at 10, worst first) with their
  weakest subjects and the study-coach suggested first step — the same rule
  engine the family cards use, so a teacher sees exactly what their student
  is being told to do next. The bilingual TeacherCoachCard sits under the
  early-warning card in the teacher portal overview (all-clear state when
  nothing fires; silent when the teacher has no classes). Tests: 12 new
  (7 spaced-repetition incl. an end-to-end generate → answer-wrong → re-ask →
  answer-right memory cycle, 5 teacher-coach incl. scoping and refusals).
  Gates: tsc clean, lint 0 errors (40 warnings, baseline), jest 643/643
  (78 suites), build ✓, seed ✓ on a fresh database. No new package.
- **Achievement badges and digital portfolios (FUT-09, task 15):** gamification
  lands as three pieces. (1) Badge definitions — a school defines badges once
  (bilingual names, emoji icon, colour) with an optional auto rule
  (ATTENDANCE_PCT / GRADE_AVG / HOMEWORK_ON_TIME / LIBRARY_LOANS) and a
  threshold; badges without a rule are handed out by staff. (2) A
  deterministic, idempotent rules engine (`src/lib/badges.ts`): inclusive
  thresholds, a student with no effective records never qualifies (no fake
  0%/100%), an unknown rule or a junk threshold can never award itself, the
  whole school is evaluated with grouped queries in one pass, already-held
  pairs are filtered before createMany (so a re-sync creates nothing), and a
  student whose numbers later drop keeps what they earned — badges are earned,
  not confiscated. (3) Digital student portfolios — staff record projects,
  artwork, competitions, certificates and reading with bilingual titles,
  descriptions and a link. Reading follows the family-privacy rule (staff with
  students:read see everyone, students see their own shelf, parents their
  children — studentAccess, not a bare permission, so students are not asked to
  hold students:read); writing is academic:manage for badges and a new
  portfolio:manage permission (teachers, academic managers, principals, school
  admins) for portfolios. APIs: badges/definitions (GET any session,
  POST/PATCH/DELETE academic:manage — deleting an awarded badge is refused,
  deactivate instead), badges/sync (academic:manage, idempotent),
  students/[id]/badges (GET family, POST/DELETE academic:manage) and
  students/[id]/portfolio (GET family, POST/PATCH/DELETE portfolio:manage),
  all audit-logged; the family portal reads everything in one call from
  /api/v1/assistant/achievements (STUDENT self, PARENT per-child, staff 403).
  UI: a bilingual badge shelf + portfolio list in the student and parent
  overviews (per child for parents), and /admin/achievements with two tabs —
  badge management (create/edit with rule + threshold + icon + colour, guarded
  delete, sync button with created/evaluated result, award dialog with revoke)
  and the portfolio manager (class → student, add-item form, delete). Demo
  seed: five starter badges, six awards, six portfolio items. SCHEMA CHANGE:
  three new tables — fresh databases get them from `prisma db push`, existing
  ones from prisma/changes/2026-12-25-badges-portfolios(.sqlite/.postgresql).sql.
  Tests: 29 new (17 badge + 12 portfolio) on throwaway databases. Gates:
  tsc clean, lint 0 errors (40 warnings, baseline), jest 631/631 (76 suites),
  build ✓, seed ✓ on a fresh database. No new package.
- **Attendance analytics (FUT-08 part 2, task 14):** a new analytics tab on the
  admin attendance screen counts attendance fully in the database (two GROUP BY
  queries — no record rows are loaded into the application) and stays honest
  about "no data": a class or student with no effective records shows "no
  data", never 0% or 100%. Conventions match promotion's: only SUBMITTED
  sessions count (drafts never do), attended = PRESENT + LATE, and EXCUSED
  lowers the effective total (`pct = attended / (records − excused)`). The
  panel shows the overall rate against the previous period of the same length
  (an inclusive window immediately before — 12-01..12-07 pairs with
  11-24..11-30, and the two windows can never overlap; a single-day period
  gets a single-day previous window), per-class rows with bilingual class
  names, weekday and month breakdowns (SQLite epoch-millis and PostgreSQL
  timestamp dialects both covered), and two watchlists: frequent lateness
  (≥ 3 lates) and rising absences (≥ 2 now and more than the previous period),
  capped at 10 rows, worst first. `GET /api/v1/analytics/attendance` needs
  attendance:read — teachers see only the classes they teach (homeroom or
  class-subject), parents and students are refused; a staff member with no
  employee profile gets a clear 403, not an empty screen. The CSV export
  (`GET /api/v1/analytics/attendance/export`) needs attendance:export, which
  teachers do not hold; rows go through src/lib/csv.ts so exported text can
  never run as a spreadsheet formula, and the file keeps its UTF-8 BOM so
  Excel renders Arabic (asserted on the raw bytes, because Response.text()
  strips a leading BOM). Every export is audit-logged. Tests: 8 behaviour
  tests on a throwaway database (payload counts, watchlist flags, no-data
  nulls, previous-period windows, teacher scoping, teacher-without-export
  403, parent/student 403s, CSV rows + injection survival + BOM) and a
  performance test (3,000 students, 12,000 records: full school ~155 ms, one
  class ~7 ms). Gates: tsc clean, lint 0 errors (40 warnings, baseline),
  jest 602/602 (74 suites), build ✓. No schema change, no database command,
  no new package.
- **Timetable suggestions (FUT-08 part 1, task 13):** on the Timetable screen,
  staff with timetable:manage pick one or more classes, the school days, the
  daily lesson times and how many lessons a week each subject needs
  (pre-filled from each subject's weekly hours), and the app suggests a
  timetable by fixed rules: lessons spread over the week, few gaps for
  teachers, and no class, teacher or room in two places at once — also
  against the timetables of classes that were NOT chosen. The same input
  always gives the same suggestion (no randomness; the work limit is a step
  budget, not a clock), every lesson that could not be placed is listed with
  its reason (more lessons than times in the week, no free time left, or the
  search stopped early), and nothing is hidden. The suggestion shows beside
  the present timetable and nothing is saved until staff confirm. Saving is
  one transaction that re-checks every clash against the timetable as it is
  at that moment and refuses with a clear message (409) when it changed in
  the meantime — two saves at the same moment take turns. New APIs
  `POST /api/v1/timetable/suggest` and `POST /api/v1/timetable/save-suggestion`
  (timetable:manage), `src/lib/timetable-suggest.ts`, and a bilingual
  suggestion panel on /admin/timetable. Tests: 12 engine tests (determinism,
  unchosen-class clashes, off-grid slots, teacher in two classes, room
  uniqueness, too few times, work limit, teacher-gap preference, a 30-class
  school) and 4 save tests on a throwaway database (replace + untouched
  others, clash with an unchosen class → 409 with the reason, stale signature
  → 409, two saves at the same moment → one 200 one 409). No schema change,
  no database command, no new package.
- **Attendance limit of 0 works in promotion (task 12):** the dialog sent
  `Number(threshold) || undefined`, so a limit of 0 quietly meant the default
  75. A filled box now means itself — 0 promotes everyone with attendance —
  and an empty box still means the default (`parseAttendanceThreshold` in
  `src/lib/promotion.ts`). No database command.
- **A payroll run can no longer be deleted while it is being processed
  (task 12):** the DELETE now holds the row itself with a conditional
  `deleteMany where status = DRAFT` — a run that is being processed at the
  same moment deletes nothing and answers 409 instead. The race is tested at
  the same moment (10 rounds) in tests/payroll-race.test.ts. No database
  command.
- **A locally saved 0-number matches its +967 form (task 12):** comparing
  phones treats one leading 0 as Yemen (967), so "0777123456" now matches
  "+967777123456" in the guardian matches. Saved numbers are still never
  rewritten, and a match still only shows staff the guardian — nobody is
  linked automatically. No database command.
- **Docker build hygiene (task 12):** `faya-online-school/.dockerignore`
  keeps .env files, databases, uploads, node_modules, .next and .git out of
  the build context (the .env example files stay), and the database-command
  comment at the top of `deploy/docker-compose.yml` now matches
  docs/DEPLOYMENT.md (the web image holds no Prisma CLI; run
  `node scripts/faya-switch-provider.js postgres` then `npx prisma db push`
  from a checkout). No database command.
- **Browser suite rerun and the four new bilingual journeys (task 11):** the
  whole Playwright suite ran against the seeded demo database — 163 passed,
  0 failed, 3 skipped (first-run setup ×2, which needs `SETUP_KEY`, and the
  desktop-only admin sidebar check on the phone), in 5.5 minutes on the
  chromium desktop and Pixel 7 projects. New specs, each run in English and
  Arabic: the Manual review list in promotion; the enrolment box when a
  guardian has the same phone; a correction to a published report card; and
  the meeting and permission buttons for a parent with two children. No test
  was deleted, skipped or loosened; where a test was wrong it was fixed to
  the reviewed behaviour (see below), and where the app was wrong the app was
  fixed:
  - **Login page:** three specs still clicked `getByRole("button", { name:
    "Sign in" })`, which now also matches "Sign in with passkey" — they use
    the `password-login` testid like every other spec.
  - **Exams:** the exam specs now make sure the seeded quiz still has
    attempts before starting (each run consumes one; the academic manager
    raises `maxAttempts` through the API).
  - **Homework file:** the spec no longer depends on a hand-made
    "P9 Integration Assignment"; it creates its own assignment through the
    API as the teacher in the student's class.
  - **Card payments:** the "card option appears with a configured gateway"
    test encoded the rule R7 replaced — it now asserts that a fully
    configured gateway still shows no Card option and card intents stay 422
    until real charge code exists.
  - **Gradebook feed:** the feed test's exact "2 exams" came from an old
    workspace database; on a fresh seed there is one published result, so it
    now asserts the real invariants (at least one exam feeds and re-feeding
    replaces exactly the same rows).
  - **Receipt verify:** page through the whole invoice list for a payment
    instead of assuming it is on page 1.
  - **App fixes found by the suite:** the admin header's security-manager link
    now shows as an icon on phones (it was hidden below 640px, leaving mobile
    admins no path to /portal/security); guardian rows wrap on phone width
    instead of covering their own buttons; dialogs scroll when taller than
    the screen (the promotion dialog's Apply button was unreachable on a
    720px laptop); tab rows can wrap (the Report cards tab was unclickable on
    a phone); and the promotion dialog no longer re-suggests class mappings
    over a choice staff already made (the re-run of the suggestion could
    silently restore a mapping set to None).
  - **Running the suite:** with the dev server already running, set
    `E2E_NO_WEBSERVER=1` in the server's environment — Playwright then skips
    its own webServer block and the login routes skip the 10/min limiter, so
    the API-login specs no longer hit 429 after ten logins. Documented in
    `e2e/README.md`. No database command.
- **Safe CSV exports (task 10):** in the four exports, text that starts with
  `=`, `+`, `-`, `@`, a tab or a line break gets an apostrophe in front, so
  Excel shows it and doesn't run it. This includes phone numbers saved with a
  `+`. Amounts stay numbers. No database command.
- **Risk alerts cover every student, and stay with staff (task 9):** the
  dashboard and the alerts check all active students, 200 at a time, and no
  longer stop after the first 200. Parents and students never receive the risk
  level or score: `GET /api/v1/analytics/early-warning` answers them 403, the
  parent portal no longer shows the warning card, and the study coach gives
  next steps only. No database command.
- **Parent portal buttons act for the right child (task 8):** in the
  all-children view, Request meeting and New request open for the child on
  whose card they were pressed. Both used the first child before. No database
  command.
- **Promotion asks staff about students without attendance (task 7):** a
  student with no attendance to judge by is no longer promoted by itself. They
  are listed under Manual review, staff promote or hold back each one, and
  anyone left undecided stays in the old class and is listed again next time.
  The choices are in the audit log. No database command.
- **Corrections after the review of R1 to R7 (R8):**
  - **Report cards:** a correction ranks the student with the same function as
    Generate, so rank and average stay the same when no grade changed. Other
    students' cards are still not touched, so two published cards can show the
    same rank after a correction. The New version box also lists a subject that
    would disappear, and refuses to save when someone else corrected the card
    in the meantime. The version and its date show on the card for families and
    staff. The reason stays with staff.
  - **Gradebook feed:** the fed grades of every subject the caller may feed are
    replaced, so the last score of a subject goes away with its exam. Homework
    that moved to another term moves along, and homework set back to draft is
    not fed.
  - **Payroll:** saving a payslip and processing the run take turns on
    PostgreSQL too, so the totals always match the payslips.
  - **Draft homework** no longer counts as missing homework.
  - **Enrolment:** staff see the parent from the application, choose the
    relationship (nobody is saved as Father by default), see what "same person"
    leaves out, and can't enroll while the matching guardians are not loaded.
  - **Exams tab:** school admins and academic managers no longer get
    "Insufficient permissions" when they open an exam.
  - **Busy database:** when too many requests meet, the answer is 503 "The
    system is busy" and not "Unexpected server error".
  - **PostgreSQL:** the grade-source-key file is corrected. It could not run
    before.
- **Small fixes (review finding R7):**
  - **Card payments stay off until gateway code really exists:** one switch
    (`CARD_GATEWAY_IMPLEMENTED` in `src/lib/finance-extras.ts`) is off, so the
    Card option is hidden and card intents are refused (422) even when a
    gateway address and API key are saved in the settings — only real charge
    code may enable them. The settings screen keeps working.
  - **Payslips save in one step:** the payslip adjustment re-checks the run's
    status and saves inside one transaction (totals refreshed inside it), and
    processing a run flips the status and computes its totals in one
    transaction — a payslip saved while the run is being processed is either
    fully included or refused, never half-applied.
  - **Draft homework is invisible to families:** students and parents no
    longer see DRAFT assignments in the assignments list, the portal summary
    or the study coach, and a submission to a draft is refused (422). Staff
    still see and finish their drafts. Tested as a student and as a parent.
  - **Task 4 has real database tests:** the protected homework-file download
    (teacher opens the student's file, student and strangers refused, missing
    file 404, tampered path 403) runs with `npm test` on a throwaway database
    (tests/homework-file.test.ts).
  - **Existing databases:** the commands for the report-card-versions table
    (fix task 5) are listed with the other migration commands in the
    "Access, exams and first setup" section below.
- **First setup survives a slow database link (review finding R6):** the
  first-setup routine no longer issues about 260 queries in one transaction.
  Missing permissions, roles, role permissions and grade levels are written
  with createMany around a handful of reads (about ten commands), and the
  transaction now allows 30 seconds with a 10 second maxWait. Same roles and
  permissions as before, still once only, nothing changes when a run fails.
  All 10 setup tests pass unchanged, and `npm run seed` still works on a new
  empty database (verified on a throwaway database; a second seed run still
  refuses on a filled one).
- **The report cards screen opens for the staff who run exams and grades
  (review finding R5):** /admin/lms (and its menu entry) now opens for staff
  whose rights cover lms:read, exams:manage or grades:manage — the same rule
  for the page and the menu. A super administrator could always open the
  screen (the "*" wildcard); school admin and academic manager were wrongly
  locked out, and now get in. Principal, accountant, HR, librarian, IT
  support and admissions officer are still refused. Teachers still go to
  /portal — the admin layout's staff-only bounce is untouched, and so is
  rbac.ts. Inside the screen, every tab and button already shows only to
  someone whose rights cover it (questions needs exams:manage, report cards
  needs exams:grade or grades:manage, analytics needs grades:manage).
- **Fee generation cannot double-bill any more (review finding R4):** the
  already-billed invoices are read INSIDE the same transaction that writes the
  new invoices, under Serializable isolation, and the whole read+write reruns
  on a unique violation (P2002) or a serialization conflict (P2034). Three
  concurrent generations now bill each student exactly once — the losers see
  the winner's invoices and report everyone skipped. Monthly and term billing
  behaviour is unchanged. Tested on SQLite with three concurrent requests.
- **Gradebook feed: one row per source, teachers feed only their subjects
  (review finding R3):** the feed now writes ONE gradebook row per exam and
  student (the best published attempt) and per homework and student, tagged
  with a unique `sourceKey` (`exam:<examId>:<studentId>` /
  `submission:<assignmentId>:<studentId>`) — PRACTICE exams never feed, and
  the source is no longer written into `note`, which families can read. A
  teacher feeds only the subjects they teach (`classSubject.teacherId`, the
  same rule as manual grade entry); school management feeds the whole class.
  Everything runs in one transaction: rows whose exam is unpublished or whose
  homework is ungraded are removed — but only for the subjects being fed —
  and grades entered by hand are never touched. Four feeds at once leave
  exactly one row per source.
- **Existing databases:** add the unique `GradeRecord.sourceKey` column and
  convert the old fed rows (note `fed:...` → source key, duplicate copies
  removed, hand-entered grades untouched):
  `npx prisma db execute --file prisma/changes/2026-12-24-grade-source-key.sqlite.sql --schema prisma/schema.prisma`
  (use the `.postgresql.sql` file on PostgreSQL), then `npx prisma generate`.
  A new database gets the column from `npx prisma db push`.
- **Published report cards are frozen snapshots, corrections are versions
  (review finding R2):** publishing a card now saves the FULL card as version
  1 — subject lines with averages and letters, total, average, rank and
  comment — in the same transaction as the publish. Families, the portal, the
  print page and the public document check always see the newest version;
  later grade changes never alter a published card. The version number and
  its date are shown on the card and on the printed copy. A correction (New
  version) recalculates lines, total, average and rank from the current
  gradebook, requires a reason, keeps the old comment unless staff change it,
  and the dialog shows old and new values side by side before staff confirm
  (the box opens with the current comment filled in). A published card with
  no version yet (older data) is snapshotted as version 1 on first read or
  first correction, then the correction lands as version 2. The card and its
  version are always written in one transaction: two corrections at once give
  two versions in a row or one clear 409 — never a changed card without a
  version. Only the corrected student's card is touched.
- **Existing databases:** add the version-lines column once
  (`ReportCardVersion.lines`, keeps all data):
  `npx prisma db execute --file prisma/changes/2026-12-24-report-card-version-lines.sqlite.sql --schema prisma/schema.prisma`
  (use the `.postgresql.sql` file on PostgreSQL), then `npx prisma generate`.
  Then run the freeze script from the list of commands below, which fills in
  the newest version of cards that were published before.
- **Enrolment asks staff who the guardian is (review finding R1):** enrolling
  an approved application no longer hands the child to the first guardian with
  the same phone number. Staff see every guardian with that phone (name,
  relationship, their children, whether they have a login) and choose "new
  guardian" (the default, made from the application, invisible to families
  until staff link or invite the parent) or "same person". The API accepts a
  chosen guardian only from someone who manages guardians and only when the
  saved phone matches by digits (a leading 00 counts like +; saved numbers are
  never changed). When a match exists and nobody chose, the API answers 409
  with the matches and enrols nobody. Three concurrent enrolments still make
  exactly one student, and the whole conversion stays one transaction. Tests:
  7 new Jest tests (concurrency, family privacy with a shared phone, spaced
  numbers, chosen guardian, audit fields).

- **Enrolment in one transaction, guardians matched by phone (fix task 6):**
  double-clicking enroll can no longer create two students — the whole
  conversion runs in one transaction and the application row arbitrates the
  race (the loser rolls back and gets a 409); an existing guardian with the
  same phone is reused instead of duplicated. Verified live against the
  database.
- **Report cards: published cards locked, new version with a reason, and a
  gradebook feed (fix task 5):** a published card can no longer be edited or
  unpublished — corrections are issued as a new version with a required
  reason (full version history kept per card, first publication recorded as
  v1); regeneration no longer overwrites published cards; a new feed route
  turns PUBLISHED exam results and GRADED homework into gradebook records
  (idempotent, manual grades untouched). Known issue (corrected by review
  finding R5, see below): the report cards management screen was unreachable
  for every STAFF role (lms:read gate vs the staff-only admin layout) — a
  super administrator could always open it (the "*" wildcard). R5 opens the
  screen to staff holding lms:read, exams:manage or grades:manage without
  touching role permissions.
- **Teachers can open homework files (fix task 4):** student-uploaded
  homework attachments are downloadable through a protected route
  (`assignments/.../submissions/[studentId]/file`) with the same class-access
  rules as grading, path-safety checks and audit logging; the teacher grading
  dialog shows an "Open file" link. Tests: full-loop e2e (upload → open →
  student denied).
- **Card payments hidden without a real gateway (fix task 3; R7 tightens
  it):** the family pay dialog offers card only when the finance.gateway
  setting is a real HTTP gateway (URL + API key); the intents API rejects
  card intents with 422 as well. R7: even a full HTTP configuration stays
  hidden until real gateway code exists (see R7 above). The seed's
  bank-details config keeps card hidden. Tests: unit tests + e2e.
- **Payslips lock when the payroll run is processed (fix task 2; R7 makes
  the save atomic):** adjusting a payslip on a PROCESSED run is rejected by
  the API (422) and the HR UI renders those payslips read-only with a
  bilingual lock notice. R7: the status check and the save now share one
  transaction (see above).
- **Fee generation bills only the missing fees (fix task 1):** a student whose
  invoices already cover part of a grade's fee structures is billed for the
  remaining fees only — previously the generator skipped them wholesale on any
  overlap, so sibling fees could never be invoiced. The response and the
  finance UI now report everyone skipped with the reason (all fees already
  billed), and the audit log records the skip count. Bilingual skip report,
  light/dark safe. Tests: 5 unit tests + a real-DB e2e loop (regenerate
  creates nothing and lists the skips).

## [Unreleased] — FAYA brand and public website

- **Brand:** lit window logo in every header, on the sign-in page, and as the
  favicon and app icons. The Arabic school name is written فايا everywhere.
- **Design system:** FAYA colours, fonts and icons merged into `globals.css` and
  the shared components, light and dark. Fonts are served by the app. Rules and
  file map: `docs/DESIGN_SYSTEM.md`.
- **Public website:** eight pages without a sign-in (`/`, `/about`, `/learning`,
  `/classes`, `/safety`, `/admissions`, `/questions`, `/contact`) in English and
  Arabic. Still a draft: dashed labels, draft notice and `noindex` stay until
  the school supplies the missing details. The home page still shows the live
  counts, notices and events.
- **Applications:** the home, Admissions and `/apply` pages all say that
  applications are not open yet. The form still works. On opening day set
  `APPLICATIONS_OPEN` to `true` in `src/lib/site/content.ts`.
- **Text size:** no text in the app is smaller than 14px.
- **Existing databases** keep the school name saved in them. Run
  `prisma/changes/2026-12-24-school-arabic-name.sql` once (the command is in the
  file), or change the name in Settings.

## [Unreleased] — Access, exams and first setup

- **Families** see only their own children on every page and API route. One
  helper decides it: `src/lib/student-access.ts`.
- **Question bank:** listing it needs `exams:manage`, and teachers see only
  their own subjects.
- **Roles:** only a super administrator gives that role or edits such an
  account. Nobody changes their own roles or gives a role that can do more than
  their own.
- **AUTH_SECRET:** the server starts only with a private value of 32 characters
  or more. Its message shows how to make one. A new value signs everyone out.
- **Live classes** get a random room address. Only the course's teacher or an
  admin can change or cancel one.
- **Exams** have a closing time and a number of attempts, and are open only to
  the exam's class. Submitting sends the answers, unsaved answers are kept on
  the device, and the student sees "Not saved" when a save fails.
- **Attendance:** saving a class again updates each record in place.
- **First setup:** a new school starts at `/setup` with a `SETUP_KEY`. The demo
  seed runs only on an empty database, never in production, and deletes
  nothing. Demo logins show only with `FAYA_DEMO_LOGINS=1`.
- **Invitations:** staff make a one-time link for a student, guardian or
  employee and hand it over themselves. Staff approve each parent before they
  see a child. Logins that exist keep working.
- **Git** no longer tracks `.env` and `db/custom.db`. Copy both somewhere before
  you pull this into a working folder, then put them back.
- **Existing databases:** make a backup, then run these once from
  `faya-online-school`, in this order. Use the `.postgresql.sql` files on
  PostgreSQL. Skip the first two if you have already run them.

  ```bash
  npx prisma db execute --file prisma/changes/2026-12-24-question-practice-allowed.sql --schema prisma/schema.prisma
  npx prisma db execute --file prisma/changes/2026-12-24-school-arabic-name.sql --schema prisma/schema.prisma
  npx prisma db execute --file prisma/changes/2026-12-24-exam-limits.sqlite.sql --schema prisma/schema.prisma
  npx prisma db execute --file prisma/changes/2026-12-24-invitations.sqlite.sql --schema prisma/schema.prisma
  npx prisma db execute --file prisma/changes/2026-12-24-report-card-versions.sqlite.sql --schema prisma/schema.prisma
  npx prisma db execute --file prisma/changes/2026-12-24-grade-source-key.sqlite.sql --schema prisma/schema.prisma
  npx prisma db execute --file prisma/changes/2026-12-24-report-card-version-lines.sqlite.sql --schema prisma/schema.prisma
  npx prisma generate
  npx tsx prisma/changes/2026-12-24-freeze-published-cards.ts
  npx tsx prisma/changes/2026-12-24-live-class-rooms.ts
  ```

  On PostgreSQL use the `.postgresql.sql` file of the same name for each
  step, for example the report-card-versions table (fix task 5):

  ```bash
  npx prisma db execute --file prisma/changes/2026-12-24-report-card-versions.postgresql.sql --schema prisma/schema.prisma
  ```

  The report-card-versions step creates the `ReportCardVersion` table (a
  published card is locked; corrections are new versions). Existing data is
  kept. The freeze script saves a copy of every card that is already published,
  so run it before anyone enters more grades. It is safe to run twice.

## [Unreleased] — Student exams, practice questions and notices

- **Student exams:** opening an exam in the portal works again. `npm run lint`
  works on Next.js 16 and checks hook order; so does a unit test.
- **Practice questions:** practice quizzes use only questions that a teacher or
  exam manager has turned on and that no exam uses. The switch is in the
  teacher portal (Practice questions) and in the question bank. It starts off
  for every existing question, so practice quizzes stay empty until some are
  turned on. Checking answers now needs the `quizToken` returned with the quiz.
- **Notices:** the home page shows only notices for everyone that are already
  published. Signed-in people see notices for everyone and for their own group;
  teachers also see staff notices. Whoever manages announcements sees them all.
- **Calendar events:** the home page, dashboard, calendar, calendar feed and event
  reminders to parents follow the same audience rule. Whoever manages the
  calendar sees every event. An event with no audience is for everyone.
- **Install:** plain `npm ci` works again.
- **Database:** one new column, `QuestionBank.practiceAllowed`. On an existing
  database run `prisma/changes/2026-12-24-question-practice-allowed.sql` once
  (the command is in the file); no data changes.

## [Delivered] — 0.17.0 (FUT-03 batch 2: real-ceremony e2e + admin access — FUT-03 complete)

Delivered 2026-12-24.

- **Real WebAuthn e2e:** `e2e/passkey-ceremony.spec.ts` drives the full loop
  against Chromium's **virtual authenticator** (CTAP2, resident keys, UV
  enabled, auto presence) — no mocks: password sign-in → register a passkey
  through the UI → log out → sign in with the username-less discoverable
  credential → remove it, ending at the empty state. Self-cleaning: the spec
  deletes any residue before registering, so failed runs never poison later
  ones (a failure mid-run previously accumulated orphan credentials in the
  seed DB).
- **Testing bugs the new e2e exposed (all fixed in the spec, app code
  unchanged):** `waitForURL(/portal\/security/)` matches the CURRENT url's
  query string (`/login?next=/portal/security`) and resolves instantly,
  racing the login POST — replaced with content-based waits (elements that
  only exist on the rendered page); the cleanup loop counted buttons before
  the manager's initial fetch resolved (`rows === null` renders nothing) and
  no-op'd silently — it now waits for the list-or-empty-state first;
  `getByRole` regex name matching is case-sensitive without the `/i` flag.
- **Admin access:** the admin header now links to `/portal/security`
  (Fingerprint icon, bilingual `passkey.title`) — admin-family users manage
  their own passkeys too; e2e covers the click-through.
- **Gates:** tsc clean; jest 35/35 + 305/305; chromium e2e project 41/41 in
  one run (2 new tests: the full-loop ceremony + the admin header link);
  contract 57/57 with 0 deviations; `faya-verify.sh --fast` VERIFY PASS.
  FUT-03 is now fully delivered (web push in Phase 8 + passkeys batches 1-2).

## [Delivered] — 0.16.0 (FUT-03 batch 1: passkey / biometric authentication)

Delivered 2026-12-24. (Web push — the other half of FUT-03 — shipped in
Phase 8.)

- **Schema:** `PasskeyCredential` (userId, unique credentialId, public key,
  counter, transports, device type, backed-up flag, lastUsedAt; cascade
  delete with the user) + `prisma db push` — no challenge table: ceremonies
  carry their challenge in a short-lived signed JWT cookie (`faya_webauthn`,
  HS256/AUTH_SECRET, 5 min) bound to the ceremony type and user.
- **Endpoints:** `GET/POST /api/v1/auth/passkey/register-options|register`
  (any active session; attestation verified server-side, credentials stored,
  audit-logged), `GET/POST /api/v1/auth/passkey/login-options|login` (public;
  email-scoped or username-less discoverable sign-in — unknown emails return
  the same empty ceremony, no enumeration; assertion verified against the
  stored public key, counter updated), `GET /api/v1/auth/passkey` (own
  credentials, never the key bytes) and `DELETE /api/v1/auth/passkey/[id]`
  (owner-only, audit-logged).
- **Login parity:** passkey login issues the same session as the password
  route (`signSession` + SESSION_COOKIE, LoginAttempt + audit rows, counters
  reset, `lastLoginAt`). A passkey counts as full authentication — MFA is
  not re-prompted (possession + biometric/PIN already is the second factor).
- **UI:** "Sign in with passkey" on the login page (hidden when the browser
  lacks WebAuthn) + new `/portal/security` page linked from the portal
  header: register (browser ceremony), list (synced vs this-device, backed
  up, last used) and remove passkeys. Bilingual `passkey` i18n section +
  `auth.or`. Admin family reaches the same page by URL (batch 2: admin
  header link).
- **Stability fix:** the full serial e2e suite (~30 sign-ins) trips the
  10/min login rate limiter — both login routes now skip the limiter when
  `E2E_NO_WEBSERVER=1` (set only by faya-verify.sh/playwright, never in
  production). Also gave the password submit button a `password-login`
  testid after the new passkey button broke the shared e2e sign-in helper.
- **Tests:** `tests/webauthn.test.ts` (7 — rp/origin derivation incl.
  proxy headers, challenge-token binding/tampering, base64 key round-trip,
  allowCredentials mapping), e2e `passkey.spec.ts` (login button + security
  page empty state). Real ceremonies need a platform authenticator, so
  verify/login flows are covered by live checks (401 unauth, options bound
  to user + cookie, email parity, 422 garbage, 404 foreign delete). Gates:
  tsc clean, jest 35/35 + 305/305, full e2e suite 38/38 in one run,
  contract 57/57 with 0 deviations, `faya-verify.sh --fast` VERIFY PASS.

## [Delivered] — 0.15.0 (FUT-05 batch 1: adaptive practice quiz builder)

Delivered 2026-12-24.

- **Generate:** `GET /api/v1/assistant/practice-quiz` — STUDENT only (403 for
  everyone else). Builds an MCQ set from the bilingual question bank filtered
  to the student's class subjects, preferring their weakest graded subjects
  (same avg < 70% rule as the study coach, balanced one question per weak
  subject per round). The response never contains correct answers.
- **Grade:** `POST /api/v1/assistant/practice-quiz/submit` — STUDENT only,
  zod-validated `{ answers: Record<questionId, optionIndex> }` (1-50 items,
  else 422). Server-side grading re-fetches the questions; feedback reveals
  the correct option text only after submission. A corrupt stored answer
  index (out of range) can never award a point — caught by a unit test.
- **Engine:** `src/lib/practice-quiz.ts` — pure, deterministic
  `selectPracticeQuestions()` (injected rng, weak-subject interleave) and
  `gradePracticeAnswers()`; DB parts gather weak subjects + pool.
- **Honest framing:** no LLM credentials/SDK in the app, so selection is a
  documented deterministic algorithm — "adaptive", not generative.
- **Surface:** `PracticeQuizCard` in the student portal overview — generate →
  answer (radio options) → check answers → score + per-question
  correct/incorrect styling + regenerate. Bilingual i18n `practiceQuiz`
  section (en/ar).
- **Tests:** `tests/practice-quiz.test.ts` (5 selection + 5 grading tests),
  e2e `practice-quiz.spec.ts` (generate → answer → submit → score). Live
  checks: generate leaks nothing; wrong submission → 0/6 with correct answers
  revealed; right submission → 6/6; parent 403; empty answers 422. Gates:
  tsc clean, jest 34/34 + 298/298, e2e 1/1, contract 57/57 with 0 deviations,
  `faya-verify.sh --fast` VERIFY PASS.

## [Delivered] — 0.14.0 (FUT-04 batch 1: rule-based study coach)

Delivered 2026-12-24.

- **Endpoint:** `GET /api/v1/assistant/study-coach` — STUDENT → their own
  coach card; PARENT → one card per linked child; everyone else 403
  (`grades:read` gate + role filter).
- **Engine:** deterministic rule engine `src/lib/study-coach.ts` over the
  student's real data — FUT-06 early-warning signals (level, score), weakest
  graded subjects from GradeRecords (avg % < 70, top 2) and up to 3 published
  upcoming assignments in the student's class. `buildCoachActions()` is pure
  and unit-tested; same signal order as the early-warning panel.
- **Honest framing:** the app has no LLM credentials or SDK configured, so
  batch 1 is explicitly rule-based (no model call, no invented content); the
  payload is designed to serve as prompt context for a future LLM adapter.
- **Surfaces:** `StudyCoachCard` mounted in the student portal overview (under
  the welcome block) and the parent portal overview (per child, next to the
  early-warning card). Bilingual headline + actions + subject chips + due
  dates; LOW students get encouragement instead of an empty state.
- **i18n:** new `studyCoach` dictionary section (en/ar parity covered by the
  existing i18n test).
- **Tests:** `tests/study-coach.test.ts` (9 rule-engine tests), e2e
  `study-coach.spec.ts` (student + parent cards; caught and fixed a wrong
  assertion for LOW students), `scripts/faya-study-coach-live.mts` real-DB
  check (41 cards, 3 MEDIUM with actions, weakest subjects, upcoming
  homework). Gates: tsc clean, jest 33/33 + 288/288, e2e 6/6, contract 57/57
  with 0 deviations, `faya-verify.sh --fast` VERIFY PASS.

## [Delivered] — 0.13.0 (FUT-06 batch 3: HIGH-risk notification hooks)

Delivered 2026-12-24. **FUT-06 COMPLETE (3/3 batches).**

- **Trigger endpoint:** `POST /api/v1/analytics/early-warning/notify` — admin
  family only (`grades:read` + SUPER_ADMIN / SCHOOL_ADMIN / PRINCIPAL /
  ACADEMIC_MANAGER, 403 otherwise). Computes the admin-scope rows and fans out
  alerts for HIGH-risk students.
- **Fan-out:** in-app notifications (the bell feed, via the same `sendInApp`
  the admin notify module uses) to the admin family plus the homeroom teachers
  of the affected classes. Bilingual title/body with translated signal
  summaries (e.g. "Grade 1 - A · low attendance 58.3% · grade decline 14.5").
- **Dedupe:** one alert per student per 7-day window, tracked on the
  Notification rows themselves (`type=EARLY_WARNING_HIGH` + student link) — no
  schema change. Repeat calls inside the window are idempotent (0 created,
  skipped students listed in the response).
- **Admin panel:** "Notify admin team" button on the early-warning panel with
  inline bilingual outcome (sent / nothing new / error).
- **Tests:** `tests/early-warning-notify.test.ts` (6 dedupe-rule tests),
  `scripts/faya-ew-notify-live.mts` live check (real-DB fan-out 4 recipients →
  dedupe 0 → cleanup restores state), e2e 4th test (panel button → outcome
  message). Gates: tsc clean, jest 32/32 + 279/279, e2e 4/4, contract 57/57
  with 0 deviations, perm matrix ALL INVARIANTS PASS, `faya-verify.sh --fast`
  VERIFY PASS.

## [Delivered] — 0.12.0 (FUT-06 batch 2: early-warning surfaces)

Delivered 2026-12-24.

- **Admin dashboard panel** (`EarlyWarningPanel`, server-rendered): shows the
  strongest signals for the whole school to users holding `grades:read`, with
  high/medium/low summary badges, top 5 students (name, class, translated
  signal chips, risk score, level badge). Hidden entirely when nobody is at
  non-LOW risk so a healthy school keeps a clean dashboard.
- **Portal cards** (`EarlyWarningCard`, shared client component): teacher
  overview and parent overview each show the role-scoped early-warning card
  with an "all clear" empty state when everyone in scope is LOW.
- **Refactor:** metric gathering + scoring moved to
  `src/lib/early-warning-server.ts` (`computeEarlyWarningRows`); the API route
  and the admin panel share one code path. Route response unchanged.
- **Bilingual:** new `earlyWarning` dictionary section (en + ar, parity
  enforced by the i18n test); signal explanations carry their observed value
  (percent, count or points).
- **e2e:** new `e2e/early-warning.spec.ts` (3 tests: admin panel, parent card,
  teacher card). Gates: tsc clean, jest 31/31 suites + 273/273 tests, contract
  57/57 with 0 deviations, `faya-verify.sh --fast` VERIFY PASS.

## [Delivered] — 0.11.0 (Release 2 batch 1: FUT-06 early-warning engine)

Delivered 2026-12-23. FUT-06 scheduled by owner instruction after RC1 completion
(recorded in TASK_TRACKER §14).

- **Scoring engine** `src/lib/early-warning.ts`: pure, deterministic,
  explainable — 5 documented signals (low attendance, overdue assignments with
  a point cap, missing-submission ratio, grade decline vs overall, low
  average) with exported thresholds/weights and stable signal ordering; every
  signal carries its observed value, threshold and point contribution so the
  UI can render bilingual explanations.
- **Role-scoped API** `GET /api/v1/analytics/early-warning` (permission
  `grades:read`): STUDENT → self, PARENT → linked children only, TEACHER →
  their classes (via the portal scoping helpers), admin family → all active
  students capped at 200, strongest signals first. Metrics gathered in three
  batched queries (30-day attendance, all grade records, 90-day past-due
  assignments with submissions).
- **12 unit tests** (`tests/early-warning.test.ts`): thresholds, boundaries
  (50 HIGH / 25 MEDIUM / strict-greater rules), caps, null-data behavior,
  cumulative worst case = 125 points HIGH.
- **Live verification:** admin sees 41 students (3 MEDIUM, riskiest first),
  parent exactly their 5 children, student exactly self. Full gates: 31/31
  suites, 273/273 tests, tsc clean, contract 57/57 with 0 deviations, e2e
  smoke 5/5.
- Batch 2 (next): admin analytics dashboard section + bilingual teacher/parent
  portal cards; batch 3: HIGH-risk notification hooks.

## [Delivered] — 0.10.4 (last contract deviation closed)

Delivered 2026-12-23.

- **Catch-all API envelope:** new `src/app/api/v1/[...path]/route.ts` returns the uniform
  REST envelope (`{ ok:false, error:{code:"NOT_FOUND",...} }`) for unknown `/api/v1/*`
  paths — previously the framework returned HTML there, the one documented contract
  deviation. Concrete routes always take precedence; existing endpoints unaffected.
- Contract suite now **57/57 PASS with 0 deviations** (was 57/57 + 1 deviation).
- Regression: tsc clean, e2e smoke 5/5, known paths still 401 unauthenticated.
- Environment note (sandbox ops, not code): after a workspace recycle the untracked
  `.env` must be recreated from `.env.example`; the committed relative
  `file:./db/custom.db` resolves against `prisma/`, so use an absolute path for local
  runs (e.g. `file:/home/z/my-project/faya-school/db/custom.db`).

## [Delivered] — 0.10.3 (RC hardening: session-trust fix)

Delivered 2026-12-23.

- **Security fix (found by running the full e2e battery):** `guard()` trusted the JWT
  signature alone — a token issued before a user was deleted/deactivated kept full access
  until expiry, and role/permission claims were frozen at login. Now every guarded request
  resolves the session user in the database and re-derives roles/permissions from CURRENT
  assignments (`rbac.resolveRolePerms`, shared with the login route). A revoked role stops
  working immediately; a removed user's session returns 401.
- **Client self-heal:** `apiRequest` redirects dead sessions (401 outside /login) to
  `/login?next=…` instead of leaving broken widgets on screen.
- **Portal robustness:** the student overview now renders a graceful bilingual state for
  the API's documented `student:null` payload instead of crashing on it.
- **global-error.tsx** made self-contained (hardcoded bilingual copy, inline styles) — it
  previously crashed itself on `useT()` because global-error renders outside the locale
  provider, masking original errors.
- **Test hardening:** admin timetable e2e assertion timeout raised to 20 s (dev-mode
  first-compile latency; 3/3 stable in isolation, production builds unaffected).
- **`scripts/faya-verify.sh`:** one-command release gate — tsc, Jest, permission matrix,
  Playwright battery (`--fast` skips it), backup + restore drill; reuses a running server
  or boots its own on :3100. Verified end-to-end: VERIFY PASS.
- Re-verification after all fixes: Playwright battery 39 passed, permission matrix ALL
  INVARIANTS PASS, integration 53/53, load test PASS, backup integrity ok, Jest 30/30 +
  261/261, tsc clean.

## [Delivered] — 0.10.2 (Release candidate 1.0.0 RC1)

Delivered 2026-12-23.

- **P9-15 AI share delivered:** `docs/RELEASE_NOTES.md` — bilingual release notes
  covering every module that ships in 1.0.0 (platform, academics, LMS/exams, finance/HR/
  library/transport, communication, security/operations), verified quality gates, and
  known limitations.
- `docs/RELEASE_SIGNOFF.md` — evidence-based RC package: all automated gates with their
  recorded results (unit 30/30 suites + 261/261 tests, tsc clean, contract 57/57 live +
  static 0 violations, integration 53/53 on SQLite **and** real PostgreSQL 17, e2e smoke
  5/5, permission matrix ALL PASS, load profile, backup/restore drills, health probes),
  documented deviations, outstanding school-side blockers, and a three-signature
  sign-off block.
- Final RC sanity on the release commit: e2e smoke 5/5 PASS (7.3 s), Jest 30/30 +
  261/261, tsc clean, deep health ok.
- Tracker: P9-15 → Prepared (awaiting school owner + IT signatures).

## [Delivered] — 0.10.1 (PostgreSQL swap gate closed)

Delivered 2026-12-23.

- **P9-12 verified for real (was deferred "no Docker"):** the schema was switched to
  PostgreSQL, `prisma db push` + full seed ran on a real PostgreSQL 17 (embedded
  binaries), the app booted against PG and the acceptance gate re-run live —
  P9-02 integration **53/53 PASS**, P9-03 contract **57/57 PASS** (+ static 0 violations),
  deep health `database ok`. The whole schema is PostgreSQL-compatible with zero
  model changes.
- **Bug fix:** `scripts/faya-switch-provider.js` silently no-opped — its regex matched
  `provider = "postgresql"` inside an explanatory schema comment instead of the
  datasource line. Now anchored to line start; round-trip verified by grepping the
  datasource line itself.
- **Docs honesty:** the repo ships no migration history, so production bootstrap is
  `prisma db push` (verified on PG 17) — DEPLOYMENT.md §5/§11, GO_LIVE_CHECKLIST §2 and
  the compose usage comment corrected; NestJS swap target keeps `migrate deploy`.
- SQLite profile restored and re-verified after the gate (provider line 17 = sqlite,
  dev server deep health ok).

All notable changes to the **FAYA-Online-School** project (bilingual Arabic RTL / English LTR
School Management System + LMS) are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html), and dates use the Asia/Aden
timezone.

---

## [0.3.0] — 2026-12-22

Phase 5 delivery: Teacher, Student, and Parent Portals (role dashboards for teachers, students,
and parents; teacher attendance, course and lesson workspace, gradebook, and assignment
grading; student homework, results, and report cards; parent fee statements, permission and
meeting requests; in-app messaging and notifications). Later phases remain listed as planned
below.

### Added

#### Role dashboards
- One `/portal` page dispatching by role: teacher, student, and parent dashboards with bilingual
  tab navigation (Arabic RTL verified); admin-family users continue to the admin area.

#### Teacher portal
- My-classes overview with student counts and homeroom badges; inline attendance taking per
  class (date picker, per-student PRESENT/ABSENT/LATE/EXCUSED, mark-all helper) reusing the
  Phase 4 sessions API.
- Lesson workspace: today's schedule from the timetable plus full course manager —
  create/edit/publish courses, add/edit/delete lessons with bilingual titles, content, video
  and material links.
- Gradebook: term/class/subject selection scoped to subjects the teacher actually teaches,
  per-student record rows, five grade types, bulk score saving with roster and range validation,
  per-student averages.
- Assignments: creation with due dates and max scores, submission lists per assignment,
  per-student grading with score + feedback and automatic notifications to the student and
  their guardians.
- Incoming meeting requests with approve/decline/propose-new-time/complete actions.

#### Student portal
- Overview with attendance rate, upcoming assignments (with submission status), upcoming exam
  schedule, recent grades and unread counters.
- My courses: published course catalog for the student's class with lesson viewer (content,
  video, materials, prev/next).
- Homework: submission with text and/or file upload (type and size validated), late flagging,
  resubmission (resets grading after confirmation), teacher feedback and scores.
- Results: per-term grades with subject averages and published report cards (average, rank,
  homeroom comment, subject breakdown).
- Exam schedule tab and notifications bell with mark-as-read / mark-all-read.

#### Parent portal
- Child switcher driving every tab; per-child overview with outstanding fee balance, attendance
  rate and absences this month.
- Homework and exam tracking (read-only), results with report cards, fee statements (invoices
  with status badges, balance, payments list), monthly absence breakdown with recent records.
- Permission requests (early pickup, leave, visitor, other) with status tracking and decision
  notes.
- Meeting requests to their children's teachers with reschedule responses (approve/decline
  proposals).

#### Communication
- In-app messaging between teachers and parents and between teachers and students, enforced by
  class-linkage policy: inbox/sent, unread counters, read receipts, reply and compose with
  role-scoped contact directories.
- Notifications feed backing every workflow (grading, decisions, meeting updates, messages)
  with bilingual titles.

#### Tests
- New portal scoping test suite (parent-child authorization, message policy, late submissions,
  appointment transitions); portal role tests; E2E coverage of student homework submission,
  parent permission request and meeting request flows, teacher approve flow, RTL rendering, and
  admin redirect.

### Changed
- Portal summary endpoint now follows the same role precedence as the portal page
  (teacher > student > parent).
- Messages API returns sender and recipient objects alongside the counterpart summary.
- Permission-request listing admits exactly the roles holding students:update (admission
  officers can now list what they can decide).
- Contact directories for non-portal staff roles return empty instead of the full directory.

### Fixed
- Multi-role (student + parent) sessions no longer crash the student dashboard.
- Parent overview no longer shows "Not submitted" for graded assignments; report-card lines
  render per-subject averages instead of blank scores.
- Invoice status badges cover the real enum (issued, partially paid, cancelled) in both
  languages.
- Meeting requests require a reason (matching the API) and parents can no longer send
  subject-less messages.
- Teachers can no longer read report cards of students outside their classes or grade students
  outside the class roster; submissions to closed assignments are rejected.
- Gradebook subject picker only offers the teacher's own subjects.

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
- 17 roles: Super Administrator, School Administrator, Principal, Vice Principal, Exam Officer,
  Counselor, Academic Manager, Teacher, Student, Parent/Guardian, Accountant, Admission Officer,
  HR Manager, Librarian, Health Officer, Welfare Officer, IT Support.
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

## [Delivered] — 0.10.0 (Phase 10 — deployment readiness)

Delivered 2026-12-23.

- Deployment stack (P10-01/02/03): versioned `Dockerfile` (multi-stage Next.js standalone, non-root, HEALTHCHECK), `deploy/docker-compose.yml` (app + PostgreSQL 16 + Redis 7 + MinIO + Nginx + Prometheus + Grafana), `deploy/nginx.conf` (TLS/HSTS, auth rate-limit zones, websocket-safe live location, static caching), `.env.production.example`.
- Monitoring (P10-06): `GET /api/health` (liveness + `?deep=1` database ping), `deploy/prometheus.yml` (blackbox + exporters), `deploy/alerts.yml` (full minimum alert set incl. backup-failure alert), `deploy/grafana-dashboard.json` (FAYA Golden Signals).
- Backup automation (P10-05): `scripts/faya-backup.sh` (pg_dump/VACUUM INTO + checksum + retention, verified live on the SQLite path) scheduled via `deploy/systemd/faya-backup.{service,timer}`.
- Data migration (P10-08): `docs/import-templates/students.csv` + `scripts/faya-import-students.mjs` (dry-run validation with class resolution and duplicate detection, transactional commit; verified 3/3 valid on template, 2 defect classes caught on a flawed file).
- Provider swap gate (P9-12 support): `scripts/faya-switch-provider.js` (SQLite ↔ PostgreSQL, round-trip verified).
- Runbooks (P10-04/07/09/14/15/16): `docs/GO_LIVE_CHECKLIST.md` (evidence-gated go-live), `docs/SUPPORT_PLAN.md` (support tiers, procedures, incident response, handover acceptance); DEPLOYMENT.md updated to reference the shipped artifacts.
- Training (P10-10/11/12/13): `docs/USER_MANUAL.md` (bilingual) + `docs/TRAINING_GUIDE.md` (admin/IT/teacher/finance/parent session outlines with success criteria).

## [Delivered] — 0.9.0 (Phase 9 — Testing and Security)

Delivered 2026-12-23.

- Unit test expansion (P9-01): 30 Jest suites / 261 tests green — new suites for session token lifecycle (sign/verify, tamper + expiry rejection, MFA audience separation), API envelope and list-parameter contracts, QR document verification codes, exam viewer classification, CSV serialization.
- Integration tests (P9-02): 53 checks across 5 end-to-end workflows — admissions→enrollment→attendance, exam create→online attempt→grading, invoice→payment intent→finance confirm, course→lesson→assignment→submission→grade, broadcast→notification delivery.
- API contract tests (P9-03): static route-hygiene scan (136 routes: 100% handle()-wrapped, 100% zod-parsed mutations, 108/110 guard-protected with documented exemptions, rate-limit contract 4/4) plus a runtime envelope suite (57 checks: uniform ok/error shapes, pagination meta, 401/403/404/422 codes, security headers on pages and API).
- E2E Playwright suite (P9-04/05/06): journeys for admin/teacher/parent/student sign-in and portal access, RTL/LTR flip verification, mobile Pixel-7 viewport checks (no horizontal overflow), verify-page negative case, unauthenticated bounce-to-login.
- Permission matrix (P9-07): 12 seeded role users × 14 endpoints probed live against the invariant set — ALL PASS; parent scoping runtime check included.
- Tenant isolation audit (P9-08): 42 files with schoolId filters, portal endpoints userId/student-scoped, platform tables permission-gated; single-school assumption documented.
- Performance/load test (P9-09): six-endpoint latency profile (p95 ≤ 22 ms), 25-way concurrent mixed reads (p95 234 ms, no 5xx), concurrent examination flow (75 requests in 933 ms, no 5xx).
- Backup/restore drill (P9-10): VACUUM INTO backup with integrity_check on backup and restored copy, row-count parity, orphan check, 5-backup retention (`scripts/faya-backup-drill.mjs`).
- Security assessment + remediation (P9-11): findings and fixes recorded in docs/SECURITY.md §10 — security response headers on every route (CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, HSTS), PARENT /students IDOR fixed (scoped to own children), rate limits added to auth/mfa and attendance/checkin, and /admin area role gate added (student/parent/teacher sessions are redirected to /portal instead of browsing the admin shell).
- UAT preparation (P9-14): docs/UAT_PLAN.md with five rounds of bilingual staff test scripts and a defect triage guide.
- Regression cycle (P9-13): full Jest suite + `tsc --noEmit` green after every remediation.

## [Delivered] — 0.8.0 (Phase 8 completion)

Delivered 2026-12-23 (three-agent workflow).

- Live sessions (P8-05): Zoom/Teams/Meet/Jitsi/OTHER providers, auto-generated Jitsi rooms, admin management + portal join view with role-scoped visibility.
- Calendar subscription feed (P8-09): per-user rotating token, RFC 5545 ICS feed (sessions, exams, events) usable from Google/Apple/Outlook calendars.
- Online payments (P8-06): manual/bank-transfer/card payment intents, amount validation against remaining due, finance confirmation flow (records payment, updates invoice, fires payment.recorded webhook + bilingual in-app notification), gateway settings (masked secrets, https-only gateway URL).
- QR document verification (P8-08): HMAC doc codes for receipts and report cards, public rate-limited /verify page, QR boxes embedded on print documents.
- Web push (P8-04): VAPID keys, service worker, subscription API with cleanup of expired endpoints, PUSH channel in broadcasts delivers real web-push.
- Print/PDF service (P8-07): bilingual receipt and report-card print pages (browser print-to-PDF) with embedded verification QR.
- FIX: finance invoice list is now portal-scoped — parents/students see only their own invoices (Phase 7 gap found by the Phase 8 smoke).
- New: `web-push` dependency, VAPID env keys, `.env.example`.

## [Delivered] — 0.7.0 (Integrations and Notifications core)

Delivered 2026-12-22 (Phase 8 core, multi-agent workflow).

- Channel adapters for EMAIL / SMS / WHATSAPP / PUSH: console (simulated) and generic HTTP gateway providers, retry with exponential backoff, secrets masked in every API response, per-channel configuration persisted in settings.
- Notification center: audience broadcast with dry-run preview, emergency workflow (EMERGENCY type + audit trail), bilingual template CRUD with {{variable}} rendering and system-template protection.
- Delivery history with channel/status/search filters and per-status summary (P8-12).
- Automated reminders (fees due, exams upcoming, homework due, events) with recipient preview, Arabic-first parent messaging, 200-send safety cap (P8-10).
- Outbound webhooks: HMAC-SHA256 signed deliveries (X-FAYA-Signature/X-FAYA-Timestamp), subscription CRUD with https-only endpoints, test ping, delivery log and retry; emission wired into announcement and payment creation.
- New integrations permission category (notify/integrations/webhooks) — 67 permissions total; admin pages /admin/notify, /admin/integrations, /admin/webhooks.

## [Delivered] — 0.6.0 (Finance, HR, Library, Transportation)

Delivered 2026-12-22 (Phase 7, multi-agent workflow).

- Fee structures per academic year and grade level with invoice generation (transactional, duplicate-guarded).
- Refund management: request with refundable-amount guard, approval workflow (PENDING → APPROVED → PAID), decision audit.
- Per-student financial statements: invoices, payments, refunds, scholarships and outstanding totals.
- Employee salaries and contract types; payroll runs generated from stored salaries with configurable allowance/deduction percentages, payslip-level adjustments and run processing (DRAFT → PROCESSED, totals recomputed, delete guarded).
- Leave request approval surface for HR managers (approvals reuse the Phase 5 leave API).
- Library: catalog with ISBN/categories/copy inventory, borrowing with availability control, returns with automatic overdue fines, library summary.
- Transportation: vehicles, bilingual routes with stops, student assignment (one route per student, move semantics), capacity utilization summary.
- New "operations" permission category (library/transport) and staff modules wiring; 62 permissions total.

## [Delivered] — 0.4.0 (LMS and Assignments)

Delivered 2026-12-22 (Phase 6, part 1).

- Course management (class-based enrollment, categories via subject, publish/draft states) and lesson management with video, audio/PDF, and document material links.
- Lesson progress tracking with per-course completion bars; course discussion forums with student questions, replies, teacher answers and thread resolution.
- Assignments authoring, online submissions (text and file) with late tracking, grading, feedback and resubmission (attempt counter).
- Homework reminders through in-app notifications; completion status per class.

## [Delivered] — 0.5.0 (Examinations and Report Cards)

Delivered 2026-12-22 (Phase 6, part 2).

- Examination engine: creation with bilingual titles, scheduling, online delivery with a server-enforced countdown, incremental answer autosave and auto-submission at zero.
- Bilingual question bank (MCQ, true/false, short answer, essay) with difficulty and points; per-exam question attachment with synced totals.
- Randomized question and option order per attempt (seeded Fisher-Yates); answers stored as option values so re-shuffling never corrupts grading; correct answers never leave the server during delivery.
- Automatic grading for objective questions; manual grading queue for essays with per-question scoring and final-score override.
- Result publication controls (publish/unpublish) and re-examination management (reopen for retake; best attempt surfaces in portals).
- Weighted grade capture (configurable per class-subject assessment weights) with 4.0 GPA and letter-grade mapping.
- Bilingual printable report cards (print-to-PDF) with subject lines, rank, GPA and teacher comments; publication gating for students and parents.
- Class performance analytics: per-subject weighted averages, letter distributions, exam summaries (staff-only, teacher-scoped).

## [Planned] — 0.6.0 (Finance and HR Deepening)

- Expenses, budgets, expanded financial reporting, and a payment reversal workflow.
- Payroll, salaries, and leave management (HR module).
- Library and transportation management modules.

## [Planned] — 1.0.0 (Production Hardening)

- NestJS + PostgreSQL + Redis production swap completed and load tested.
- Encryption at rest, WAF, antivirus upload scanning, session revocation, MFA recovery codes.
- WAL archiving for lower RPO; disaster-recovery runbook; penetration test and UAT sign-off.
- Notifications and communication center (email/SMS) and bilingual certificates.

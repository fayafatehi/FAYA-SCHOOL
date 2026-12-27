# FAYA Student — Mobile App (FUT-02, batches 1 + 2a)

Standalone React Native + Expo app for **students** of the FAYA-Online-School
system. Arabic-first (RTL), bilingual (Arabic / English), light theme, and
built directly on the real backend REST API (`/api/v1`) — zero mock data.

- Monorepo root: `/` (Next.js 16 school management system)
- This app: `mobile/student-app/` (Expo managed workflow, expo-router, TypeScript strict)
- Sister app: `mobile/parent-app/` (FUT-01 batches 1-2) — same architecture,
  fully self-contained code (no cross-app imports)
- Never move this app under `faya-online-school/` (inotify watch-limit outage on that tree)

## Toolchain

| Piece            | Version (pinned in `package.json`) |
| ---------------- | ---------------------------------- |
| Expo SDK         | 58.1.5 (current stable `latest` in the registry) |
| React Native     | 0.88.2                             |
| React            | 19.3.0                             |
| expo-router      | 58.1.2                             |
| TypeScript       | 6.0.3 (strict)                     |
| Jest / ts-jest   | 30.5.2 / 29.4.15 (node env, lib-only tests) |

## Getting started

```bash
cd mobile/student-app
npm ci               # or: npm install — no --legacy-peer-deps needed (M1)
npx expo start                   # press a (Android) / i (iOS simulator)
```

Quality gates used in CI-ish checks:

```bash
npm run typecheck    # tsc --noEmit  (0 errors)
npm test             # jest (14 suites / 197 tests, lib logic only)
```

## API base URL (`EXPO_PUBLIC_API_URL`)

The app talks to the Next.js backend at `process.env.EXPO_PUBLIC_API_URL`,
defaulting to `http://localhost:3000`.

| Environment                  | Value                                   |
| ---------------------------- | --------------------------------------- |
| iOS simulator / web browser  | `http://localhost:3000` (default)       |
| Android emulator             | `http://10.0.2.2:3000` (host loopback)  |
| Physical device / production | LAN IP or deployed origin, e.g. `https://school.example.com` |

Set it per launch:

```bash
EXPO_PUBLIC_API_URL=http://10.0.2.2:3000 npx expo start
```

or persist it in `mobile/student-app/.env` (committed values are
environment-specific, so this file is git-ignored).

## Demo QA login (seeded data — README/QA only, never hardcoded in app code)

| Email                 | Password    | Role    |
| --------------------- | ----------- | ------- |
| `student@faya.school` | `Faya@2026` | STUDENT |

The account (Omar Ali, `FAYA-STU-0001`, Grade 1 - A) has assignments,
grades, attendance sessions, notifications and a teacher message seeded.
MFA is disabled for this account; the MFA branch (below) is fully implemented
for accounts that enable it.

## Role gate

`GET /auth/me` must report a role set that includes **STUDENT**. Sessions
without it (parent/staff accounts) land on the "Access not authorized" screen
(`app/not-student.tsx`) with a real logout — staff/parent sessions are never
kept inside the student app. A STUDENT+PARENT session is accepted (the backend
itself resolves such sessions to the STUDENT payload first).

## Batch-1 scope (this delivery)

- **Auth**: email/password login, MFA (6-digit) branch, profile verification,
  logout. Session = httpOnly JWT cookie `faya_session` captured from
  `Set-Cookie`, stored in `expo-secure-store` under `faya.session` (MFA
  pre-token under `faya.mfa`). 401 UNAUTHENTICATED self-heals: the stored
  cookie is dropped and the app routes back to login (signal is deduped to
  guard against redirect loops). Logout always discards the stored cookie.
- **Overview tab**: student identity header (localized name, student number,
  class chip), attendance-rate bar for the last 30 days (`null` → "no
  attendance data yet", never 0%), "My absences" quick-action card, upcoming
  assignments (subject, due date, max score, submission status localized from
  the seeded enum PENDING/SUBMITTED/GRADED + score when graded), recent grades
  (type label with raw-code fallback, subject, score/maxScore fraction + %).
  Pull-to-refresh, skeletons, error-retry, empty states — including the
  "no student profile linked" state.
- **Notifications tab**: real list with unread highlighting, tap to mark
  read (`PATCH /notifications/{id}/read`), "mark all as read"
  (`PATCH /notifications/read-all`), pull-to-refresh, error/empty states.
- **Messages tab**: inbox/sent toggle (`GET /messages?box=…`), sender or
  recipient display, snippet/date/read state, detail screen; unread inbox
  messages are marked read on open (`PATCH /messages/{id}` with
  `{ action: "read" }`). "New message" opens the compose stack screen with a
  recipient picker fed by `GET /messages/contacts` (the backend canMessage
  policy gives a student the teachers of their classes); FORBIDDEN from the
  policy surfaces as a banner, never a dead end.
- **My absences** (stack screen from the Overview quick action):
  `GET /portal/absences?months=1|3|6|12` — STUDENT **self-view** (no
  `studentId` param is sent; the backend resolves the session's own profile,
  a foreign id → 403). Months chip selector (default 3), stacked monthly bars
  (present/late/absent/excused) with a rate label (`null` → "no data"),
  recent records (date, status badge, minutes late, reason, approval chip).
  Pull-to-refresh, skeleton, error/empty states.
- **Settings tab**: profile from `/auth/me` (name, email, role pill) plus
  student number and class from the portal summary, language switcher
  (English / العربية) persisted to AsyncStorage, restart note, real logout
  with confirmation.

### Endpoints wired into screens

| Endpoint | Usage |
| --- | --- |
| `POST /api/v1/auth/login` | login, capture `faya_session` / `faya_mfa` |
| `POST /api/v1/auth/mfa` | MFA verification (swaps `faya_mfa` for a session) |
| `GET /api/v1/auth/me` | bootstrap verification + profile + STUDENT role gate |
| `POST /api/v1/auth/logout` | logout, then always clear the store |
| `GET /api/v1/portal/summary` | Overview + tab badges (unread counts) |
| `GET /api/v1/portal/absences?months=` | My-absences screen (self-view) |
| `GET /api/v1/notifications` | notifications list + unreadCount |
| `PATCH /api/v1/notifications/{id}/read` | mark one read |
| `PATCH /api/v1/notifications/read-all` | mark all read |
| `GET /api/v1/messages?box=inbox\|sent` | messages lists |
| `PATCH /api/v1/messages/{id}` (`{action:"read"}`) | mark message read on open |
| `GET /api/v1/messages/contacts` | compose recipient picker (teachers of my classes) |
| `POST /api/v1/messages` | send a message (201 `{id}`; FORBIDDEN → banner) |

## Batch-2a scope (this delivery)

- **Homework** (stack screen from the Overview quick action):
  `GET /api/v1/assignments?upcoming=1` and the unfiltered list (Upcoming / All
  chips; the backend role-scopes rows to the student's own class and inlines
  the own submission). Rows show title, subject, localized due date with an
  overdue indicator, the locked submission badge contract (PENDING → neutral,
  SUBMITTED → saffron, GRADED → teal, late → danger dot), score when graded
  and a CLOSED lock chip.
- **Homework detail + submit** (`app/homework/[id].tsx`): instructions,
  due/max score, class, teacher, and the own-submission panel (status,
  submitted-at, late flag, score + teacher feedback, attached-file name).
  The backend has **no GET /assignments/{id}** — the row is resolved from the
  STUDENT-scoped list and re-fetched after submit. The submit form posts
  **multipart FormData** to `POST /api/v1/assignments/{id}/submissions`: a
  written answer (≤ 5000 chars with live counter — mirrored from the backend
  `MAX_CONTENT`) and/or an optional file via `expo-document-picker`
  (extensions pdf/png/jpg/jpeg/webp/doc/docx/txt, ≤ 10 MB; validation is
  pre-mirrored client-side and 422s surface inline, localized). Re-submit is
  supported (button reads "Update submission"; a graded re-send flips the
  submission back to PENDING server-side). CLOSED assignments hide the form
  behind an explanatory banner.
- **Courses** (stack screen): `GET /api/v1/courses` — published courses for
  the student's class plus school-wide ones; cards carry subject, class,
  teacher and the lesson count.
- **Course detail** (`app/courses/[id].tsx`): `GET /api/v1/courses/{id}` —
  header, overall progress bar computed from the per-lesson completion flags
  (STUDENT sessions), and the lessons list in `orderIndex` order with
  completion checkmarks. The detail re-fetches on focus so lesson toggles are
  reflected immediately.
- **Lesson view** (`app/courses/[id]/lesson.tsx`): lesson content scroll,
  video/material sections that open the URLs externally via `Linking` (no
  embedded player this batch — opening externally is the real behavior), and
  the completion toggle `POST /api/v1/lessons/{id}/progress` `{ completed }`
  with an optimistic update + error rollback; the course progress bar updates
  live while toggling.
- Overview quick actions now carry **Homework** and **Courses** cards next to
  the batch-1 absences card (same quick-action pattern).

### Batch-2a endpoints wired into screens

| Endpoint | Usage |
| --- | --- |
| `GET /api/v1/assignments?upcoming=1` | homework list (Upcoming chip) + detail resolution |
| `GET /api/v1/assignments` | homework list (All chip) + detail resolution |
| `POST /api/v1/assignments/{id}/submissions` | multipart submit (text and/or file; re-submit allowed) |
| `GET /api/v1/courses` | courses list cards |
| `GET /api/v1/courses/{id}` | course detail, lessons in order + completion flags |
| `POST /api/v1/lessons/{id}/progress` | mark/unmark lesson completion |

## Batch-2b scope (exams + report cards)

- **Exams list** (`app/exams.tsx`): `GET /api/v1/exams` — the backend scopes
  rows to the student's own class (DRAFT hidden, examDate ascending). Rows
  carry the status chip contract (PUBLISHED teal, SCHEDULED saffron, CLOSED
  muted), exam type, title, date, duration, total score and a "Take exam"
  CTA on open exams.
- **Exam detail** (`app/exams/[id].tsx`): `GET /api/v1/exams/{id}` — meta
  card (subject, type, date, duration, total score, question count, term,
  class, shuffle flags), best score, the own results list (attempt number,
  status, score/grade when published) and the attempt CTA: active attempt →
  Resume; PUBLISHED → Start; SCHEDULED → "not open yet" hint
  (examDate−15 min); CLOSED → no CTA. Refreshes on focus.
- **Exam take** (`app/exams/[id]/take.tsx`): `POST /api/v1/exams/{id}/attempt`
  begins the attempt (409 ATTEMPT_ACTIVE → `GET .../attempt` resumes;
  EXAM_NOT_OPEN surfaces with opensAt). The server owns the clock
  (`remainingSeconds` seeds a local 1s tick). Answers autosave via PATCH ~800
  ms after the last change and on navigation/background; submit confirms
  bilingually (mentioning unanswered questions) then
  `POST .../attempt/submit` — GRADED shows score/grade, SUBMITTED shows the
  awaiting-teacher card. One question per screen with a numbered jump grid.
- **Report cards** (`app/report-cards.tsx`): `GET /api/v1/report-cards`
  (STUDENT self-view, published-only). Cards show term, average %, rank, GPA,
  letter badge, comment and an expandable subject breakdown.

### Batch-2b endpoints wired into screens

| Endpoint | Usage |
| --- | --- |
| `GET /api/v1/exams` | exams list |
| `GET /api/v1/exams/{id}` | exam detail, results, attempt CTA |
| `POST /api/v1/exams/{id}/attempt` | begin attempt (409 ATTEMPT_ACTIVE / EXAM_NOT_OPEN) |
| `GET /api/v1/exams/{id}/attempt` | resume the active attempt |
| `PATCH /api/v1/exams/{id}/attempt` | autosave answers |
| `POST /api/v1/exams/{id}/attempt/submit` | hand in + auto-grade |
| `GET /api/v1/report-cards` | term report cards (self-view) |

## Batch-2 outlook

- Push notifications

## Bilingual + RTL behavior

- Typed dictionaries: `src/i18n/en.ts` (source of truth, 190 keys) and
  `src/i18n/ar.ts` (190 keys, hand-written Arabic) typed as
  `Record<TranslationKey, string>` — TypeScript rejects missing or extra
  keys; a jest test re-checks parity at runtime.
- Default locale is **`ar`**; persisted in AsyncStorage under `faya.locale`;
  switchable on the login screen and in Settings.
- `I18nManager.allowRTL(true)` runs at app start and `forceRTL` follows the
  locale. **Standard React Native limitation:** the forced layout direction is
  captured at native startup, so a language switch fully mirrors the UI only
  after an app restart (Settings shows this note). Meanwhile every layout
  uses the direction-aware helpers in `src/lib/rtl.ts` (`rowDir`/`textDir`),
  which compare the locale against `I18nManager.isRTL`, so screens stay
  correct both before and after the restart.

## Architecture map

```
app/
  _layout.tsx            providers + auth gate (splash while booting, retry on boot error)
  index.tsx              status-based redirect (login / mfa / not-student / tabs)
  login.tsx              bilingual form, validation, server error banner, MFA branch
  mfa.tsx                6-digit code verification with retry
  not-student.tsx        role gate screen with real logout
  absences.tsx           My-absences stack screen (monthly bars + records, self-view)
  messages/compose.tsx   New-message stack screen (recipient picker, subject, body)
  homework.tsx           Homework list (Upcoming/All chips, badges, overdue/late)
  homework/[id].tsx      Homework detail + multipart submit (text/file, re-submit)
  courses.tsx            Courses list cards (subject/class/teacher/lesson count)
  courses/[id].tsx       Course detail (progress bar + ordered lessons)
  courses/[id]/lesson.tsx Lesson view (content, external video/material, completion toggle)
  exams.tsx              Exams list (status chips, type, date, take CTA)
  exams/[id].tsx         Exam detail (meta, best score, results, attempt CTA)
  exams/[id]/take.tsx    Exam take (attempt, autosave, pager, submit)
  report-cards.tsx       Report cards (term, average, rank, GPA, subjects)
  (tabs)/
    _layout.tsx          bottom tabs + unread badges (summary-driven)
    index.tsx            Overview (identity header, attendance, assignments, grades)
    notifications.tsx    Notifications
    messages.tsx         Messages (inbox/sent + new-message action)
    messages/[id].tsx    Message detail (marks read)
    settings.tsx         Settings (profile + student ID/class, language, logout)
src/
  theme.ts               FAYA brand tokens (teal/saffron/ink/mist/paper/danger, radius 8/12, 44pt controls)
  i18n/                  en.ts + ar.ts + provider (useT: t, locale, isRTL, setLocale)
  lib/
    api-client.ts        fetch wrapper: envelope parsing, ApiError{code,message,status},
                         15s AbortController timeout, cookie attach, 401 self-heal signal
    cookie.ts            Set-Cookie capture (getSetCookie() with get('set-cookie') fallback)
    session-store.ts     SecureStore persistence (faya.session / faya.mfa) + memory cache
    auth.ts              login / submitMfa / logout / fetchProfile flows
    auth-context.tsx     booting → anon | pendingMfa | notStudent | authed | bootError
    portal.ts            typed endpoint functions (summary, absences, notifications,
                         messages, contacts, compose)
    use-summary.ts       data hooks (loading/refreshing/error/refresh; auth-gated shared
                         resources; useAbsences(months), useContacts)
    app-providers.tsx    shared summary/messages contexts (one fetch per user, app root)
    normalize.ts         defensive payload → strict types (student summary, absences, …)
    summary-utils.ts     pure shaping/formatting (attendance %, status mapping, dates)
    absences-utils.ts    pure absences shaping (month order/labels, rate null, tones)
    homework-utils.ts    pure homework shaping (badge contract, overdue/late, closed)
    homework-submit.ts   pure submission validation + FormData builder (backend-mirrored)
    course-utils.ts      pure course shaping (lesson order, progress %, toggle, URL gate)
    exam-utils.ts        pure exam shaping (window mirror, clock, chips, progress, payloads)
    report-card-utils.ts pure report-card shaping (average, letter badge, line sort)
    message-compose.ts   pure compose validators (subject/body bounds)
    errors.ts            ApiError code → localized message mapping
    rtl.ts               direction-aware layout helpers
    tone.ts              react-native-free PillTone union shared by pure helpers + UI
  components/
    ui.tsx               FAYA primitives (Screen, headers, Card, Pill, bars, banners, states…)
    splash.tsx           boot splash + retry surface
tests/                   jest + ts-jest (node env): envelope + multipart, cookies, session store,
                         dictionary parity, student summary shaping, absences shaping,
                         compose + submission validation, homework/course shaping,
                         exam/report-card shaping, lockfile sync (plain npm ci)
```

## Fonts note

The app uses system fonts. The FAYA brand faces — **Alexandria** (Latin) and
**IBM Plex Sans Arabic** — can be added later via
`@expo-google-fonts/alexandria` + `@expo-google-fonts/ibm-plex-sans-arabic`
and `expo-font` loading in the root layout without touching any screen code.

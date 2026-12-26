# FAYA Parent — Mobile App (FUT-01, batches 1-2)

Standalone React Native + Expo app for **parents** of the FAYA-Online-School
system. Arabic-first (RTL), bilingual (Arabic / English), light theme, and
built directly on the real backend REST API (`/api/v1`) — zero mock data.

- Monorepo root: `/` (Next.js 16 school management system)
- This app: `mobile/parent-app/` (Expo managed workflow, expo-router, TypeScript strict)
- Backend contract: `docs/MOBILE_API.md` + `scripts/probe-mobile-api.mjs` (live probe, all checks PASS)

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
cd mobile/parent-app
npm ci               # or: npm install — no --legacy-peer-deps needed (M1)
npx expo start       # press a (Android) / i (iOS simulator)
```

Quality gates used in CI-ish checks:

```bash
npm run typecheck    # tsc --noEmit  (0 errors)
npm test             # jest (unit tests, lib logic only)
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

or persist it in `mobile/parent-app/.env` (committed values are
environment-specific, so this file is git-ignored).

## Demo QA login (seeded data — README/QA only, never hardcoded in app code)

| Email               | Password    | Role   |
| ------------------- | ----------- | ------ |
| `parent@faya.school`| `Faya@2026` | PARENT |

The account has 5 linked children with assignments, grades, attendance,
balances, notifications and messages. MFA is disabled for this account; the
MFA branch (below) is fully implemented for accounts that enable it.

## Batch-2 scope (this delivery)

- **Quick actions on Overview**: three cards (Fees / Absences / Appointments)
  pushing the new stack screens. The selected child (child-switcher context)
  is shared app-wide, so picking a child on Overview drives Fees and Absences.
- **Fees** (`app/fees.tsx`): `GET /portal/fees?studentId=…` per the selected
  child — total-outstanding header, invoice rows (invoiceNo, issue/due dates,
  total/paid/balance, status badge with localized labels + color coding
  PAID→teal, PARTIALLY_PAID→saffron, ISSUED→neutral, OVERDUE→danger) and
  payments (receiptNo, amount, method, date, reference). Pull-to-refresh,
  skeleton, error-retry, empty states. The API enforces `isChildOfParent`
  (403 FORBIDDEN otherwise) and surfaces through the standard error states.
- **Absences** (`app/absences.tsx`): `GET /portal/absences?studentId=…&months=`
  with a 1/3/6/12-months chip selector (default 3) — monthly stacked bars
  (present/late/absent/excused) with a rate label (`null` → "no data") and a
  recent-records list (date, status badge, minutes late, absence reason,
  approval chip). All states + pull-to-refresh.
- **Appointments** (`app/appointments.tsx`): `GET/POST/PATCH /appointments`.
  "Book a meeting" opens a full-screen form (teacher picker from
  `/messages/contacts` filtered to role TEACHER, optional child picker,
  future-only date-time via `@react-native-community/datetimepicker` 9.2.1 —
  Android chained dialogs, iOS two-step inline picker — reason 1-500 with a
  live counter, inline validation, success state + list refresh). Parent
  transition guard: only RESCHEDULED items show the proposed-time banner with
  APPROVE (confirm dialog) / DECLINE (dialog with optional note ≤ 300 chars);
  every other status is read-only — invalid transitions are never offered
  (mirrors the backend `allowedAppointmentTransitions(..., "PARENT")` map).
- **Messages compose** (`app/messages/compose.tsx`): "New message" button on
  the Messages tab → recipient picker (contacts), subject (≤ 150) and body
  (≤ 4000) with counters, inline validation, submit → navigate back with the
  sent box refreshed. Envelope errors (e.g. FORBIDDEN from the canMessage
  policy) show in a banner — never a dead end.
- **Shared architecture**: summary/messages providers hoisted to the root
  layout (single fetch per user, still auth-gated) + a child-selection
  context; new hooks `useFees` / `useAbsences` / `useAppointments` /
  `useContacts`; pure shaping modules `fees-utils.ts`, `absences-utils.ts`,
  `appointments-utils.ts` (`parentActionsFor`), `message-compose.ts` — all
  unit-tested (jest suites now 10 / 125 tests — a lockfile-sync suite guards
  plain `npm ci`; i18n parity still enforced with
  the ~80 new dictionary keys in en + ar).

### Batch-2 endpoints wired into screens

| Endpoint | Usage |
| --- | --- |
| `GET /api/v1/portal/fees?studentId=` | Fees screen (per selected child) |
| `GET /api/v1/portal/absences?studentId=&months=` | Absences screen (per child + window) |
| `GET /api/v1/appointments` | Appointments list |
| `POST /api/v1/appointments` | Book a meeting (201 `{id}`) |
| `PATCH /api/v1/appointments/{id}` | Parent answers a RESCHEDULED proposal (APPROVED/DECLINED) |
| `GET /api/v1/messages/contacts` | Teacher picker (book form) + recipient picker (compose) |
| `POST /api/v1/messages` | Send a message (201 `{id}`) |

## Batch-1 scope

- **Auth**: email/password login, MFA (6-digit) branch, profile verification,
  logout. Session = httpOnly JWT cookie `faya_session` captured from
  `Set-Cookie`, stored in `expo-secure-store` under `faya.session` (MFA
  pre-token under `faya.mfa`). 401 UNAUTHENTICATED self-heals: the stored
  cookie is dropped and the app routes back to login (signal is deduped to
  guard against redirect loops). Logout always discards the stored cookie
  (the JWT itself is stateless and valid up to 8h — server-side logout does
  not revoke it).
- **Overview tab**: child switcher chips (localized name + class), attendance
  rate bar (`null` → "no attendance data yet", never 0%), absences this
  month, outstanding balance (SAR-formatted), upcoming assignments (subject,
  due date, submission status + score), recent grades (type, subject,
  score/maxScore). Pull-to-refresh, skeletons, error-retry, empty states.
- **Notifications tab**: real list with unread highlighting, tap to mark
  read (`PATCH /notifications/{id}/read`), "mark all as read"
  (`PATCH /notifications/read-all`), pull-to-refresh, error/empty states.
- **Messages tab**: inbox/sent toggle (`GET /messages?box=…`), sender or
  recipient display, snippet/date/read state, detail screen; unread inbox
  messages are marked read on open (`PATCH /messages/{id}` with
  `{ action: "read" }`).
- **Settings tab**: profile from `/auth/me`, language switcher
  (English / العربية) persisted to AsyncStorage, restart note, real logout
  with confirmation.
- **Role gate**: sessions whose `/auth/me` roles lack `PARENT` get a
  "not authorized" screen with a working logout.

### Endpoints wired into screens

| Endpoint | Usage |
| --- | --- |
| `POST /api/v1/auth/login` | login, capture `faya_session` / `faya_mfa` |
| `POST /api/v1/auth/mfa` | MFA verification (swaps `faya_mfa` for a session) |
| `GET /api/v1/auth/me` | bootstrap verification + profile + role gate |
| `POST /api/v1/auth/logout` | logout, then always clear the store |
| `GET /api/v1/portal/summary` | overview + tab badges (unread counts) |
| `GET /api/v1/notifications` | notifications list + unreadCount |
| `PATCH /api/v1/notifications/{id}/read` | mark one read |
| `PATCH /api/v1/notifications/read-all` | mark all read |
| `GET /api/v1/messages?box=inbox\|sent` | messages lists |
| `PATCH /api/v1/messages/{id}` (`{action:"read"}`) | mark message read on open |
| `GET /api/v1/messages/contacts` | fetched by the lib layer (compose flow lands in batch 2) |

## Bilingual + RTL behavior

- Typed dictionaries: `src/i18n/en.ts` (source of truth) and `src/i18n/ar.ts`
  typed as `Record<TranslationKey, string>` — TypeScript rejects missing or
  extra keys; a jest test re-checks parity at runtime.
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
  index.tsx              status-based redirect (login / mfa / not-parent / tabs)
  login.tsx              bilingual form, validation, server error banner, MFA branch
  mfa.tsx                6-digit code verification with retry
  not-parent.tsx         role gate screen with real logout
  fees.tsx               Fees stack screen (invoices + payments, per selected child)
  absences.tsx           Absences stack screen (monthly bars + records)
  appointments.tsx       Appointments stack screen (list + book modal + approve/decline)
  messages/compose.tsx   New-message stack screen (recipient picker, subject, body)
  (tabs)/
    _layout.tsx          bottom tabs + unread badges (summary-driven)
    index.tsx            Overview (per-child cards + quick actions)
    notifications.tsx    Notifications
    messages.tsx         Messages (inbox/sent + new-message action)
    messages/[id].tsx    Message detail (marks read)
    settings.tsx         Settings
src/
  theme.ts               FAYA brand tokens (teal/saffron/ink/mist/paper/danger, radius 8/12, 44pt controls)
  i18n/                  en.ts + ar.ts + provider (useT: t, locale, isRTL, setLocale)
  lib/
    api-client.ts        fetch wrapper: envelope parsing, ApiError{code,message,status},
                         15s AbortController timeout, cookie attach, 401 self-heal signal
    cookie.ts            Set-Cookie capture (getSetCookie() with get('set-cookie') fallback)
    session-store.ts     SecureStore persistence (faya.session / faya.mfa) + memory cache
    auth.ts              login / submitMfa / logout / fetchProfile flows
    auth-context.tsx     booting → anon | pendingMfa | notParent | authed | bootError
    portal.ts            typed endpoint functions (summary, notifications, messages,
                         fees, absences, appointments, compose)
    use-summary.ts       data hooks (loading/refreshing/error/refresh; auth-gated shared
                         resources; useFees/useAbsences/useAppointments/useContacts)
    app-providers.tsx    shared summary/messages contexts + child-selection context
    normalize.ts         defensive payload → strict types
    fees-utils.ts        pure fees shaping (outstanding math, status tones/labels)
    absences-utils.ts    pure absences shaping (month order/labels, rate null, tones)
    appointments-utils.ts pure appointment logic (parentActionsFor guard, tones, form validation)
    message-compose.ts   pure compose validators (subject/body bounds)
    summary-utils.ts     pure shaping/formatting (attendance %, money, status mapping, dates)
    errors.ts            ApiError code → localized message mapping
    rtl.ts               direction-aware layout helpers
    tone.ts              react-native-free PillTone union shared by pure helpers + UI
tests/                   jest + ts-jest (node env): envelope, cookies, session store,
                         dictionary parity, formatting helpers, 401 self-heal,
                         fees/absences/appointments shaping, compose validation,
                         lockfile sync (npm ci must work without --legacy-peer-deps)
```

## Fonts note

The app uses system fonts. The FAYA brand faces — **Alexandria** (Latin) and
**IBM Plex Sans Arabic** — can be added later via
`@expo-google-fonts/alexandria` + `@expo-google-fonts/ibm-plex-sans-arabic`
and `expo-font` loading in the root layout without touching any screen code.

## Remaining outlook (post batch 2)

- Push notifications (expo-notifications; backend VAPID/web-push already prepared)
- Invoice detail drill-down (line items) and PDF receipts
- Appointment reschedule proposals from the parent side (backend currently
  restricts proposals to teachers/admins)
- Deeper attendance analytics (per-subject session breakdown)

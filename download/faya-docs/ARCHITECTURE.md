# ARCHITECTURE.md — FAYA-Online-School

> Status: Phase 1–3 delivery (2026-12-22). Companion docs: PROJECT_PLAN.md, REQUIREMENTS.md, DATABASE_SCHEMA.md, API_DOCUMENTATION.md, SECURITY.md, DEPLOYMENT.md, DEVELOPMENT_ROADMAP.md, TASK_TRACKER.md.

## 1. System overview

FAYA-Online-School is a bilingual (Arabic RTL / English LTR) multi-school platform. It follows a **modular monolith** architecture: one deployable web application with strictly layered internals, ready to split services out later (per the plan's recommendation).

```
┌──────────────────────────────────────────────────────────────────┐
│  Client (browser, responsive, dark/light, AR-RTL / EN-LTR)       │
│  React 19 server + client components · Tailwind v4 · shadcn/ui   │
└──────────────────────────────┬───────────────────────────────────┘
                               │ HTTPS (Nginx TLS termination in prod)
┌──────────────────────────────▼───────────────────────────────────┐
│  Next.js 16 App Router (single origin, port 3000)                │
│                                                                  │
│  ├─ Pages (RSC): /public · /login · /admin/* · /portal           │
│  │    session guard → permission check → DB read → render        │
│  │                                                               │
│  ├─ API layer: /api/v1/* route handlers                          │
│  │    guard(permission) → zod validation → service logic →       │
│  │    prisma write → audit log → { ok, data | error } envelope   │
│  │                                                               │
│  ├─ proxy.ts (edge): JWT session check + security headers        │
│  │                                                               │
│  └─ Domain libs (src/lib): auth · rbac · i18n · audit ·          │
│       rate-limit · csv · validation                              │
└───────┬──────────────────┬───────────────────┬──────────────────┘
        │                  │                   │
   Prisma ORM        jose JWT (HS256)    In-memory rate limiter
        │
┌───────▼──────────────────────────────────────────────────────────┐
│  Database (SQLite in preview / PostgreSQL in production)          │
│  48 tables across 12 domains · school_id tenant scoping          │
└──────────────────────────────────────────────────────────────────┘
```

## 2. Production stack vs. preview adaptation

| Concern | Production target (per plan) | This preview environment | Swap path |
|---|---|---|---|
| Frontend | Next.js + TypeScript + Tailwind + shadcn/ui | Same | none |
| Backend API | NestJS REST modules | Next.js route handlers with the same layered structure (guard → zod → service) | Business logic lives in `src/lib` + route handlers; each module maps 1:1 to a NestJS module/controller/service |
| Database | PostgreSQL 16 | SQLite (sandbox-managed `DATABASE_URL`) | Set `provider = "postgresql"` in `prisma/schema.prisma`, set `DATABASE_URL`, run `prisma migrate deploy` (see DATABASE_SCHEMA.md §7) |
| Cache / rate limit | Redis | Fixed-window in-memory limiter (`src/lib/rate-limit.ts`) | Replace `rateLimit()` internals with Redis INCR/EXPIRE — signature is unchanged |
| Object storage | S3-compatible (MinIO) | Not exercised in Phase 3 (no file upload UI) | Presigned-upload helper to be added in Phase 5 (lesson materials) |
| Realtime | WebSockets (same origin) | Not exercised in Phase 3 | Gateway forwards port 3000; add a WS server mounted on the same origin |
| Auth | JWT/OIDC + RBAC + MFA | JWT (HS256, jose) httpOnly cookie + RBAC + TOTP MFA | same |
| Deployment | Docker + Nginx + CI | `npm run dev` on port 3000 | compose files documented in DEPLOYMENT.md |
| Testing | Jest + Playwright | Jest (21 unit tests) + Playwright config & smoke spec (`npx playwright install chromium` required) | same |

The adaptation is deliberate: every seam that a production swap touches is behind a single module (`prisma client`, `rate-limit`, route handlers) so no application logic changes.

## 3. Repository layout

```
faya-online-school/
├─ prisma/
│  ├─ schema.prisma          # 48 models, 12 domains, commented
│  └─ seed.ts                # deterministic bilingual demo data (npx tsx prisma/seed.ts)
├─ src/
│  ├─ proxy.ts               # edge session guard + security headers (Next 16 "proxy" = middleware)
│  ├─ app/
│  │  ├─ page.tsx            # public school website (bilingual, DB-driven)
│  │  ├─ login/              # sign-in + TOTP MFA step
│  │  ├─ admin/              # dashboard shell (layout guards session + permissions)
│  │  │  ├─ page.tsx         # analytics dashboard (real aggregates)
│  │  │  ├─ students/[id]/   # SIS detail (profile, guardians, enrollments, fees)
│  │  │  ├─ staff/ academics/ attendance/ finance/ announcements/
│  │  │  ├─ users/ roles/    # administration + permission matrix
│  │  │  ├─ reports/ calendar/ settings/ audit/
│  │  ├─ portal/             # student & parent portal (read-only foundation)
│  │  ├─ api/v1/             # REST route handlers (see API_DOCUMENTATION.md)
│  │  ├─ not-found.tsx global-error.tsx
│  ├─ components/
│  │  ├─ ui/                 # shadcn/ui primitives (button, dialog, select, table...)
│  │  ├─ app/                # shell (nav, header, locale/theme switchers), module clients
│  │  └─ charts/             # Recharts wrappers
│  ├─ lib/
│  │  ├─ prisma.ts           # client singleton
│  │  ├─ auth/               # session (jose), password (bcryptjs), totp (RFC 6238)
│  │  ├─ rbac.ts             # 52-permission catalog + 12 role baselines
│  │  ├─ api.ts              # guard(), envelope, pagination, error mapping
│  │  ├─ audit.ts rate-limit.ts csv.ts utils.ts
│  │  └─ i18n/               # shared.ts (client-safe) + index.ts (server) + dictionaries/{en,ar}.ts
│  └─ middleware  (proxy.ts)
├─ tests/                    # Jest unit tests (rbac, i18n parity, totp, finance/csv)
├─ e2e/                      # Playwright smoke spec
├─ docs/                     # this documentation set
└─ package.json
```

## 4. Request lifecycle (API example: create student)

1. `POST /api/v1/students` → route handler.
2. `guard(req, "students:create")` — verifies the JWT session cookie (jose), checks `hasPermission(session.perms, "students:create")`; returns 401/403 envelope on failure.
3. zod schema validates the body (422 with issue details on failure).
4. Business rules: sequential student number (`FAYA-STU-XXXX`), optional guardian + link row created in the same `db.student.create` nested write; enrollment row when a class is assigned.
5. `logAudit()` records CREATE with actor, IP, UA, metadata (never throws into the main flow).
6. Response: `{ ok: true, data: { id, studentNo } }` or `{ ok: false, error: { code, message, details? } }`.

Errors are mapped centrally in `handle()`: `ZodError → 422`, `P2002 → 409 DUPLICATE`, `P2025 → 404`, unexpected → 500 (logged server-side, generic message client-side).

## 5. Authentication & session design

- **Credentials:** bcrypt (cost 10). `AUTH_SECRET` (≥32 chars) signs HS256 tokens.
- **Session:** JWT in `faya_session` httpOnly SameSite=Lax cookie, 8h, payload = user id, email, names, locale, role keys, resolved permission keys.
- **MFA:** TOTP per user (RFC 6238, ±1 step window). Login step 1 returns `mfaRequired` + short-lived `faya_mfa` cookie; step 2 (`/api/v1/auth/mfa`) verifies the code and issues the session. Enforcement is automatic whenever `mfaEnabled` is set.
- **Lockout:** 5 consecutive failures → 15-minute lock; every attempt is persisted to `LoginAttempt` and failures audited.
- **Rate limiting:** login endpoint limited to 10 requests/min/IP (in-memory; Redis in production).
- **Edge guard (`proxy.ts`):** verifies signature/expiry only (cheap), redirects unauthenticated users from `/admin`, `/portal` to `/login?next=…`; full permission checks happen server-side in layouts, pages and route handlers (defense in depth).

## 6. Authorization model (RBAC)

- **Permission catalog:** 52 keys `module:action` (e.g. `students:create`, `attendance:mark`, `finance:export`) across 9 categories — seeded into the `Permission` table and mirrored in `src/lib/rbac.ts` as code.
- **Roles:** 12 baseline roles (`SUPER_ADMIN` uses the `*` wildcard; others map to explicit key lists). `RolePermission` rows are editable at runtime via **Roles & Permissions** (roles:manage) — the code baseline is the initial seed, the DB is the source of truth.
- **Multi-role users:** permission sets are unioned at sign-in and embedded in the session.
- **Enforcement layers:** (1) edge session check, (2) server layout/page guards → `ForbiddenScreen`, (3) API `guard()` per handler, (4) UI affordances hidden without permission. Tests cover the resolution logic (`tests/rbac.test.ts`).
- **Scoping rules beyond permissions:**
  - Parents can only read their own linked children (enforced in the student GET handler + portal queries).
  - Teachers mark attendance only for classes they teach (homeroom or subject assignment).
  - All school data rows carry `schoolId` (multi-school isolation at query level).

## 7. i18n & RTL architecture

- Locale resolution: `faya_locale` cookie → `en` default. `<html lang dir>` is set server-side (no redirect — the preview gateway requires `/` to respond directly).
- Dictionaries: typed `en.ts` / `ar.ts` (~340 keys) — a Jest test enforces **key parity** and non-empty Arabic strings.
- Client access via `LocaleProvider` + `useT()`; server components use `getDictionary(locale)`.
- RTL: logical CSS utilities (`ms-`, `pe-`, `start-`, `end-`, `rtl:` variants) throughout; chevrons/directional icons flip via `rtl:rotate-180`. Arabic line-height adjusted globally.
- **Bilingual data pattern:** user-facing entities store `name` + `nameAr` columns; the UI picks by locale; notifications/announcements/events store both languages. Fonts: Alexandria (display) + IBM Plex Sans Arabic (body), self-hosted via `next/font`.
- Dates/numbers localized with `Intl` (ar-AE / en-GB); CSV exports carry a UTF-8 BOM so Arabic opens correctly in Excel.

## 8. Data & audit conventions

- cuid() string primary keys; `schoolId` scoping on domain tables; timestamps on mutable records.
- **Soft deletion** where history matters (students → WITHDRAWN, employees → TERMINATED, users → deactivated); hard delete only when unreferenced (subjects/terms fall back to deactivate-on-reference).
- **Financial integrity:** payment creation rejects amounts above the remaining balance, updates invoice `paid` and derives status (`ISSUED → PARTIALLY_PAID → PAID`) in one flow; deletion of students with unpaid invoices is blocked.
- **Audit trail:** `AuditLog` for LOGIN/LOGIN_FAILED/MFA_FAILED/LOGOUT/CREATE/UPDATE/DELETE/EXPORT/PAYMENT_RECORD with actor, IP, UA, JSON metadata; visible in the Audit Log screen (audit:read).

## 9. Performance notes

- Dashboard aggregates use `count / aggregate / groupBy` (no N+1 scans); lists paginate at 10–12 rows with server-side search.
- Session JWTs avoid per-request DB lookups; Prisma client is a singleton.
- Frontend: server components fetch initial data; client components only re-fetch on interaction; charts are client-isolated.

## 10. Known boundaries of this delivery (honest scope)

- LMS (courses/lessons), assignments UI, exam engine, report cards, HR/payroll, library, transport UIs are **schema-ready but UI deferred** (Phases 5–7 per DEVELOPMENT_ROADMAP.md). Seeded rows exist for assignments/submissions/exams so Phase 5 starts against real data.
- Email/SMS/WhatsApp delivery, payment gateways, S3 uploads, WebSocket realtime: integration phase (Phase 7).
- The in-memory rate limiter resets on process restart — production swap documented above.

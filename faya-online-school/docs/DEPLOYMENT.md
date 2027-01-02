# FAYA-Online-School — Deployment Guide

| | |
|---|---|
| Document | DEPLOYMENT.md |
| Project | FAYA-Online-School — Bilingual (Arabic RTL / English LTR) School Management System + LMS |
| Version | 0.1.0 — last updated 2026-12-22 (Asia/Aden) |
| Delivery status | Phases 1–3 complete (core administration). LMS, examinations, and full finance/HR are planned for later phases; items not yet implemented are marked accordingly. |

Related documents: `SECURITY.md`, `ARCHITECTURE.md` (preview-to-production swap path), `USER_MANUAL.md`, `CHANGELOG.md`.

---

## 1. Environments

| Environment | Purpose | Data | Database | API | Rate limiting | Access |
|---|---|---|---|---|---|---|
| Development (dev) | Local engineering; automated tests | Seeded demo data (new database file to start over) | SQLite via Prisma (same schema) | Next.js route handlers (preview adaptation) | In-memory, 10/min on auth endpoints | Developers only |
| Staging | Pre-release verification, UAT rehearsal, restore drills | Anonymized copy or fresh seed | PostgreSQL 16 | NestJS REST API | Redis-backed | School staff testers, VPN-protected |
| Production | Live operation for schools | Real personal and financial data | PostgreSQL 16 (encrypted volume) | NestJS REST API | Redis-backed | Public website open; app authenticated |

Preview note: the preview environment runs the Next.js route-handler adaptation with SQLite
and in-memory rate limiting; the swap path (NestJS + PostgreSQL + Redis) is documented in
ARCHITECTURE.md, and the Prisma schema and permission model are identical in both.

---

## 2. Production Topology

Modular monolith (per the plan recommendation for the first release): one web service, one
API service, shared PostgreSQL/Redis/S3 backends, background workers for queues.

```
                        Internet
                           |
                   [ Firewall / WAF ]
                           |
                +----------v----------+
                |   Nginx (TLS 1.2+)  |   TLS termination, HTTP->HTTPS redirect,
                |   :80  ->  :443     |   gzip, static asset caching, CSP headers,
                +-----+---------+-----+   connection-level rate limits
                      |         |
       +--------------v---+ +---v--------------+
       | Next.js web app  | | NestJS REST API  |
       | SSR + static     | | OpenAPI docs,    |
       | :3000            | | guards :3001     |
       +---------+--------+ +--------+---------+
                 |                   |
                 |     +-------------+-------------+
                 |     |             |             |
        +--------v-----v-+   +-------v-----+   +---v-----------+
        | PostgreSQL 16  |   | Redis 7     |   | S3 / MinIO    |
        | Prisma, WAL    |   | cache+queues|   | documents/    |
        | encrypted vol. |   | persistence |   | media bucket  |
        +----------------+   +-------------+   +---------------+
                 |                   |
        +--------v-------------------v--------+
        | Background workers                  |
        | (mail queue, CSV exports, backups,  |
        |  scheduled jobs)                    |
        +-------------------------------------+

 Observability : Prometheus -> Grafana dashboards -> Alertmanager
                 node/postgres/redis exporters, centralized logs
 Backups       : nightly pg_dump + object storage sync -> backup volume + off-site
```

Sizing (initial single-school deployment): 2 vCPU / 4 GB RAM is the floor; 4 vCPU / 8 GB
RAM plus a separate backup disk is recommended. Never expose db, redis, or minio ports
publicly.

---

## 3. docker-compose.yml (Production Stack Reference)

Shipped and versioned in the repository since Phase 10:

- `Dockerfile` — multi-stage Next.js standalone build (non-root, built-in HEALTHCHECK
  probing `/api/health`).
- `deploy/docker-compose.yml` — the runnable stack for the CURRENT single-service app:
  `web` (this app) + `postgres:16` + `redis:7` + `minio` + `nginx` + `prometheus` +
  `grafana`, all volumes persisted, `env_file` driven.
- `deploy/nginx.conf` — TLS termination, HSTS + hardening headers, edge rate-limit
  zones for auth endpoints, websocket-friendly live-session location, immutable static
  caching.
- `.env.production.example` — every variable the stack needs, with generation hints.

The NestJS two-service topology (web + api below) remains the documented target for
the Phase 10 stack swap (P9-12/P10-02); swap `provider` first with
`scripts/faya-switch-provider.js postgres` and gate with the integration suite.
Values in `${...}` come from `.env` (never committed). Healthchecks gate startup
order; volumes persist all state.

```yaml
name: faya-school

services:
  nginx:
    image: nginx:1.27-alpine
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx/conf.d:/etc/nginx/conf.d:ro
      - ./nginx/certs:/etc/nginx/certs:ro
    depends_on:
      web:
        condition: service_healthy
      api:
        condition: service_healthy
    networks: [faya-net]

  web:
    image: ghcr.io/faya-school/web:0.1.0
    restart: unless-stopped
    environment:
      NODE_ENV: production
      NEXT_PUBLIC_API_URL: ${NEXT_PUBLIC_API_URL}
    expose: ["3000"]
    healthcheck: { test: ["CMD", "wget", "-qO-", "http://localhost:3000/api/health"], interval: 30s, timeout: 5s, retries: 3, start_period: 40s }
    networks: [faya-net]

  api:
    image: ghcr.io/faya-school/api:0.1.0
    restart: unless-stopped
    env_file: .env
    expose: ["3001"]
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_healthy
    healthcheck: { test: ["CMD", "wget", "-qO-", "http://localhost:3001/health"], interval: 30s, timeout: 5s, retries: 3, start_period: 40s }
    networks: [faya-net]

  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: faya_school
      POSTGRES_USER: faya
      POSTGRES_PASSWORD: ${DB_PASSWORD}
    volumes:
      - db-data:/var/lib/postgresql/data
    healthcheck: { test: ["CMD-SHELL", "pg_isready -U faya -d faya_school"], interval: 10s, timeout: 5s, retries: 5 }
    networks: [faya-net]

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - redis-data:/data
    healthcheck: { test: ["CMD", "redis-cli", "ping"], interval: 10s, timeout: 5s, retries: 5 }
    networks: [faya-net]

  minio:
    image: minio/minio:RELEASE.2024-10-13T13-34-11Z
    command: ["server", "/data", "--console-address", ":9001"]
    environment:
      MINIO_ROOT_USER: ${S3_ACCESS_KEY_ID}
      MINIO_ROOT_PASSWORD: ${S3_SECRET_ACCESS_KEY}
    volumes:
      - minio-data:/data
    expose: ["9000", "9001"]
    healthcheck: { test: ["CMD", "mc", "ready", "local"], interval: 15s, timeout: 5s, retries: 5 }
    networks: [faya-net]

volumes:
  db-data:
  redis-data:
  minio-data:

networks:
  faya-net:
```

Notes: only `nginx` publishes ports — `db`, `redis`, and `minio` are reachable only inside
`faya-net`; the worker and the Prometheus/Grafana pair are defined in
`deploy/compose.worker.yml` and `deploy/compose.monitoring.yml`. Pin image digests.

---

## 4. Environment Variables

Rules for every environment: `.env` is **gitignored and never committed** (the repository
contains only `.env.example` with placeholders; CI injects secrets from the platform secret
store), and production secrets are never reused in staging or development.

| Variable | Sample value | Notes |
|---|---|---|
| NODE_ENV | production | `development` / `staging` / `production` |
| DATABASE_URL | postgresql://faya:CHANGE_ME@db:5432/faya_school | Prisma connection string; SQLite file URL in preview |
| AUTH_SECRET | openssl rand -base64 48 output | JWT HS256 signing key; 48+ bytes; rotate on schedule (invalidates all sessions) |
| SETUP_KEY | a private value of 16+ characters | Needed once, to open `/setup` on a new empty database; remove it afterwards |
| FAYA_DEMO_LOGINS | (empty) | `1` shows the demo logins on the sign-in page; leave empty for a real school |
| AUTH_SESSION_HOURS | 8 | Session lifetime |
| AUTH_LOCKOUT_ATTEMPTS / AUTH_LOCKOUT_MINUTES | 5 / 15 | Failed attempts before lockout / lockout window |
| RATE_LIMIT_AUTH_PER_MIN | 10 | Auth endpoints, per IP |
| REDIS_URL | redis://redis:6379/0 | Cache and queues; unused in preview |
| S3_ENDPOINT | http://minio:9000 | S3-compatible endpoint (MinIO or cloud S3) |
| S3_REGION | me-south-1 | Bucket region |
| S3_BUCKET | faya-school-prod | Documents and media |
| S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY | CHANGE_ME | MinIO/S3 credentials |
| S3_FORCE_PATH_STYLE | true | Required for MinIO |
| MAX_UPLOAD_MB_DOC / MAX_UPLOAD_MB_IMG | 10 / 5 | Upload whitelist caps (SECURITY.md 7.6) |
| SMTP_HOST / SMTP_PORT | smtp.school.example / 587 | Outgoing mail; mail sending activates with the notifications phase |
| SMTP_USER / SMTP_PASS | CHANGE_ME | Mail credentials |
| SMTP_FROM | no-reply@faya.school | From address |
| NEXT_PUBLIC_API_URL | https://api.faya.school | Browser-facing API base URL |
| PUBLIC_BASE_URL | https://app.faya.school | Canonical web URL, used in links |
| SCHOOL_DEFAULT_TIMEZONE | Asia/Aden | Display and scheduling default |
| DEFAULT_LOCALE | ar | Default UI language (ar / en) |
| DB_PASSWORD | CHANGE_ME | Passed to the db service |
| BACKUP_DIR | /srv/faya/backups | pg_dump destination |
| BACKUP_RETENTION_DAYS | 30 | Backup retention |
| LOG_LEVEL | info | api/web log verbosity |

---

## 5. Deployment Steps

Release artifacts are built by GitHub Actions CI on tagged commits (`v0.1.0`); CI runs
type-check, Jest unit tests, and Playwright smoke tests before publishing images.

1. **Prepare the host.** Install Docker Engine and the compose plugin, create `/srv/faya`
   with `deploy/`, `.env`, and TLS certificates, and verify DNS (Section 8).
2. **Fetch the release.** `git fetch --tags && git checkout v0.1.0` (or copy the release
   bundle). Confirm `.env` against the table above; never edit values inside containers.
3. **Build images.** `docker compose build` (or `docker compose pull` for registry images).
4. **Start stateful services first.** `docker compose up -d db redis minio` and wait for all
   healthchecks to pass (`docker compose ps`).
5. **Create the database schema.** From a checkout of the same release, with its packages
   installed and `DATABASE_URL` set to the new database, run
   `node scripts/faya-switch-provider.js postgres`, then `npx prisma db push`. (The web image
   holds only the built app, not the Prisma command.) The repository ships no migration history; `db push` (schema sync) is the
   bootstrap path and was verified against PostgreSQL 17 (P9-12 gate: 53/53
   integration + 57/57 contract checks). Schema changes stay forward-only and
   backward-compatible (expand-contract, Section 6); the NestJS swap target
   regenerates a migration history and switches to `prisma migrate deploy`.
   When upgrading an existing database, run the files in `prisma/changes/` that are newer
   than your last release, oldest first, before starting the new version. Each file holds
   its own command and keeps existing data. After the S1 repair also run, once, after a
   backup: `npx tsx prisma/changes/2026-12-28-leaver-accounts.ts` (dry run — lists the
   accounts it would close, changes nothing), then with `--commit` to actually close the
   accounts of employees whose employment already ended. Safe to run twice.
   The S3 repair adds no columns. After it, run once on an existing database:
   `npx tsx prisma/changes/2026-12-28-health-officer.ts` — adds the HEALTH_OFFICER role and
   the two health permissions from src/lib/rbac.ts (safe to run twice). The demo nurse
   user exists only through `npm run seed` (demo data, never production).
   The S2 repair adds columns to StudentGuardian: on an existing database run
   `npx prisma db execute --file prisma/changes/2026-12-28-blocked-guardian.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2026-12-28-blocked-guardian.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   Every existing link starts unblocked, so no family is locked out. The SQLite file was
   tested on a copy of a database built from e3f76dc; PostgreSQL was NOT run by the agent.
   K1 (concern reporting) adds two School columns and the ConcernReport/ConcernNote tables:
   on an existing database run, after a backup, in this order:
   `npx prisma db execute --file prisma/changes/2026-12-31-concerns.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2026-12-31-concerns.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`, then
   `npx tsx prisma/changes/2026-12-31-welfare-officer.ts` (adds the WELFARE_OFFICER role and
   the concerns:manage permission; safe to run twice). Nobody is named automatically: the
   school names its officer and backup on the Settings page. The SQLite file was tested on a
   database built from 8b2949a; the PostgreSQL statements equal Prisma's own diff output but
   were NOT run against a live PostgreSQL server.
   K2 (consents) adds the ConsentText and ConsentAnswer tables: on an existing database run, after a backup,
   `npx prisma db execute --file prisma/changes/2026-12-31-consents.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2026-12-31-consents.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`. No role script is
   needed (no new role or permission). The SQLite file was tested on a database built from 8b2949a; the
   PostgreSQL statements equal Prisma's own diff output but were NOT run against a live PostgreSQL server.
   K3 (message review) adds the MessageReviewLog table and the ConcernReport.aboutMessageId column: on an
   existing database run, after a backup,
   `npx prisma db execute --file prisma/changes/2026-12-31-message-review.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2026-12-31-message-review.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`, then
   `npx tsx prisma/changes/2026-12-31-message-review-permission.ts` (adds the messages:review permission and
   links it to SCHOOL_ADMIN and PRINCIPAL; safe to run twice). The SQLite file was tested on a database built
   from 8b2949a; the PostgreSQL statements equal Prisma's diff output but were NOT run against a live server.
   K4 (absence messages) adds the AbsenceNotice table: on an existing database run, after a backup,
   `npx prisma db execute --file prisma/changes/2026-12-31-absence-notices.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2026-12-31-absence-notices.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`. No role script is needed.
   The switches and templates live in Setting rows (absence.enabled, absence.whatsapp, absence.titleEn/titleAr/
   bodyEn/bodyAr) and default to in-app on, WhatsApp off. The SQLite file was tested on a database built from
   8b2949a; the PostgreSQL statements equal Prisma's diff output but were NOT run against a live server.
   L4.9 (bus/handover) replaces the three FUT-era files with ONE pair — `prisma/changes/2026-12-31-bus.sqlite.sql`
   and `prisma/changes/2026-12-31-bus.postgresql.sql` — generated with `prisma migrate diff` from the state the
   earlier change files leave a database in straight to the current schema: the hashed GPS/driver keys, the trip
   windows and the VehicleLocationPing, TransportHandoverSignature and TransportPickupPerson tables. On an
   existing database run, after a backup, and ONLY AFTER all the files above in this exact order:
   2026-12-28-blocked-guardian, 2026-12-31-concerns (+ welfare-officer script), 2026-12-31-consents,
   2026-12-31-message-review (+ permission script), 2026-12-31-absence-notices, then
   `npx prisma db execute --file prisma/changes/2026-12-31-bus.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2026-12-31-bus.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`. IMPORTANT: existing
   device keys STOP WORKING (a hash cannot replace a stored plaintext) — issue new GPS and driver keys from the
   transport screen after deploying. No role script is needed. VERIFIED: the SQLite file was applied to a
   database built from main's schema plus the two files before it, WITH ROWS in School, User, Vehicle,
   TransportRoute, Student, MessageReviewLog and AbsenceNotice — after applying it, `prisma migrate diff`
   against the current schema is EMPTY and every planted row survived; the PostgreSQL statements come from the
   same Prisma diff in the PostgreSQL dialect but were NOT run against a live server (no PostgreSQL in the
   sandbox).
   K6 (AI helper gates) adds no schema — the switches live in Setting rows (ai.enabled, ai.agreementNote,
   ai.agreementDate) and the AI_HELPER consent uses the K2 tables. The helper is OFF until the school turns it on.
   The S5 repair adds three columns to Invoice (a discounted invoice's approval reason and
   who decided it and when): on an existing database run
   `npx prisma db execute --file prisma/changes/2026-12-29-invoice-approval.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2026-12-29-invoice-approval.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   The columns start empty and nothing is rewritten, so old invoices with a discount and
   old refunds stay as they are. The SQLite file was tested on a copy of a database built
   from e3f76dc (42 invoices, 13 users and 40 students intact); PostgreSQL was NOT run by
   the agent. Run the change files oldest first: the blocked-guardian file, then the
   health-officer script, then the leavers script (dry run, then `--commit`), then the
   invoice-approval file.
   M1 (nobody billed twice) adds Invoice.academicYearId and backfills the year on old
   generated invoices from their notes: on an existing database run
   `npx prisma db execute --file prisma/changes/2027-01-01-invoice-academic-year.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2027-01-01-invoice-academic-year.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   Run it AFTER the invoice-approval file. The backfill is read-only over the other
   tables and safe to run twice. An invoice whose notes match no academic year (or more
   than one) keeps the column empty and then counts for the year its issueDate falls in.
   M2 (payment by wallet) adds Payment.walletName and PaymentIntent.walletName: on an
   existing database run
   `npx prisma db execute --file prisma/changes/2027-01-01-wallets.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2027-01-01-wallets.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   Run it AFTER the invoice-academic-year file. The columns start empty (no payment
   before M2 was made by wallet), so nothing is rewritten. The school's wallet list
   lives in the Setting row `finance.wallets` and ships empty; `npm run seed` plants two
   invented demo wallets.
   M3 (credit notes) adds Invoice.credited + Invoice.refunded, five Refund columns
   (who paid it out, when, method, wallet name, reference) and the CreditNote table: on
   an existing database run
   `npx prisma db execute --file prisma/changes/2027-01-01-credit-notes.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2027-01-01-credit-notes.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   Run it AFTER the wallets file. NO backfill on purpose: refunds that were already
   marked as PAID before this change keep invoice.refunded = 0, so no family suddenly
   owes money again; only refunds marked as paid AFTER the change join refunded.
   M4 (instalments) adds the Instalment table (a plan of 2–12 parts per invoice,
   unique invoice+number) and Invoice.planReason: on an existing database run
   `npx prisma db execute --file prisma/changes/2027-01-01-instalments.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2027-01-01-instalments.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   Run it AFTER the credit-notes file. No backfill: no invoice had a plan before this
   change. What is PAID of a part is never stored — it is worked out from the
   invoice's numbers by src/lib/instalments.ts.
   M5 (the daily closing) adds the Closing + ClosingLine tables and Payment.closingId +
   Refund.closingId (Closing.sentBackReason is part of the table): on an existing database run
   `npx prisma db execute --file prisma/changes/2027-01-01-daily-closing.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2027-01-01-daily-closing.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   Run it AFTER the instalments file. No backfill: money made BEFORE this change stays
   without a closing, and the closing screen says once how many payments and paid-back
   refunds that is and what they add up to.
   T1 (names, search and numbers) adds the Arabic name parts on Student and
   AdmissionApplication and searchName on Student, Guardian, Employee, User and
   AdmissionApplication: on an existing database run
   `npx prisma db execute --file prisma/changes/2027-01-02-name-parts-searchName.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2027-01-02-name-parts-searchName.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`,
   and then IMMEDIATELY, once:
   `npx tsx prisma/changes/2027-01-02-search-names.ts`
   which fills searchName for every person (safe to run twice, prints counts only).
   Until it ran, people who were there before cannot be found by the new search.
   T2 (seat limits and the waiting list) adds AdmissionApplication.waitingSince: on an
   existing database run
   `npx prisma db execute --file prisma/changes/2027-01-02-waiting-list.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2027-01-02-waiting-list.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   No backfill: nothing was waiting before this change.
   T3 (the import screen) adds the ImportJob + ImportItem tables: on an existing database run
   `npx prisma db execute --file prisma/changes/2027-01-02-import-jobs.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma db execute --file prisma/changes/2027-01-02-import-jobs.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   No backfill: nothing was imported before this change. The legacy script
   scripts/faya-import-students.mjs is REMOVED — the import lives on the screen.
6. **Start application services and reload Nginx.** Put a private `SETUP_KEY` in `.env` for
   a first install, then `docker compose up -d web api worker`,
   confirm health endpoints (`/api/health`, `/health`) return 200, then
   `docker compose exec nginx nginx -t && docker compose exec nginx nginx -s reload`.
7. **Set up the school, on first install only.** Open `/setup`, enter the `SETUP_KEY`, the
   school's names, its grades and the first administrator with a password of their choice.
   This creates one school, the 17 roles with their permissions, the grade levels and that
   one super administrator, and it works once. Afterwards remove `SETUP_KEY` from `.env` and
   restart the web service. Never run `npm run seed` here: it is demo data with a public
   password, and it stops when `NODE_ENV` is `production` or when a user or school exists.
8. **Smoke tests.** Sign in as a non-privileged test account, create a test record, verify
   the audit log entry, verify CSV export, and verify both languages and RTL rendering.
9. **Observe.** Check Grafana dashboards and error rates for 30 minutes before announcing
   the release.

Upgrades repeat steps 2–9 with the new tag; first-install steps (4, 5 and 7) are
skipped, except the `prisma/changes/` files in step 5.

---

## 6. Zero-Downtime Notes

- **Blue-green behind Nginx:** keep the previous release running on a second compose project
  (or port set), switch the Nginx upstream to the new one, then retire the old one after the
  observation window. The upstream switch is atomic, so users see no downtime.
- **Backward-compatible migrations:** schema changes must keep the previous API version
  working (add columns; do not rename or drop in the same release). Destructive changes ship
  one release after code stops using the old shape.
- **Sessions survive deploys:** sessions are stateless JWT cookies; content-hashed build
  assets let both releases coexist during the switch. Rotating `AUTH_SECRET` invalidates all
  sessions — do it in a maintenance window.
- **Workers:** drain queues (Redis) before stopping old workers; jobs are retried, and the
  mail/export queues are idempotent by job key.
- **Healthcheck gating:** compose `depends_on` with `condition: service_healthy` prevents
  half-started releases from receiving traffic.

---

## 7. Rollback Procedure

1. **Freeze writes.** Announce a short maintenance pause if financial records were written
   since the release.
2. **Switch images back.** Stop the new app services and start the previous tag
   (`v0.1.x-1`), or flip the Nginx upstream to the still-running blue environment.
3. **Database policy.** Migrations are forward-only and **never auto-rolled back**; added
   nullable columns are harmless and are dropped in the next fixed release. If a destructive
   migration ran, restore the latest verified backup (Section 9) with a written incident
   record.
4. **Verify and record.** Repeat the smoke tests from step 8, confirm audit log integrity and
   green monitoring, then record cause, timeline, and remediation.

---

## 8. SSL/DNS Setup

- **DNS:** create `A` (or `AAAA`) records for `app.faya.school` (Next.js web app) and
  `api.faya.school` (NestJS API), plus `www` for the public site. Lower TTL to 300 seconds
  one day before go-live for fast changes.
- **TLS certificates:** Let's Encrypt via certbot (automated renewal, Nginx reload on
  renewal) or a purchased certificate, installed under `deploy/nginx/certs/`.
- **Nginx TLS policy:** TLS 1.2+ only, modern cipher list, HSTS, OCSP stapling,
  HTTP-to-HTTPS redirect, and a strict Content-Security-Policy baseline (SECURITY.md 7.8).
- **Verification:** run an external TLS rating check before go-live; certificate expiry must
  be covered by the monitoring alert (Section 10).

---

## 9. Backups and Restore Drills

Automation shipped (Phase 10): `scripts/faya-backup.sh` (pg_dump custom format for
PostgreSQL, VACUUM INTO + integrity check for the SQLite preview), checksum file,
retention pruning; scheduled by `deploy/systemd/faya-backup.service` +
`faya-backup.timer` (01:00 Asia/Aden, alert on failure wired in `deploy/alerts.yml`).

- **Nightly database backup:** `pg_dump -Fc` (custom format, compressed) at 01:00
  Asia/Aden to `BACKUP_DIR`, named `faya-YYYYMMDD.dump`, with a checksum file written
  alongside.
- **Nightly object storage sync:** bucket contents mirrored to the backup disk
  (`mc mirror` for MinIO or `aws s3 sync`) at 01:30 Asia/Aden.
- **Retention:** 30 days of daily backups (`BACKUP_RETENTION_DAYS`); weekly copies go
  off-site (second disk or cloud storage). Backups are encrypted at rest and
  access-restricted to operators.
- **Restore drill (monthly, mandatory):** restore the newest dump into an isolated database,
  run integrity spot checks, boot the API, and record restore time and backup id; a backup
  that has not been restored is not considered a backup.
- **Targets:** RPO up to 24 hours (nightly dumps; WAL archiving to reduce RPO is planned for
  1.0.0), RTO under 2 hours for a full single-server restore.
- **Application audit:** backup job failures must alert (Section 10); a silent backup failure
  is treated as a security incident.

---

## 10. Monitoring and Alerts

Prometheus scrapes exporters, Grafana provides dashboards, Alertmanager routes alerts.
Configs shipped (Phase 10): `deploy/prometheus.yml` (blackbox probes of `/api/health`
— liveness and a `?deep=1` database ping — plus node/postgres/redis/nginx exporters),
`deploy/alerts.yml` (the full minimum alert set below), and
`deploy/grafana-dashboard.json` ("FAYA Golden Signals"). The app exposes
`GET /api/health` (200 with `ok:true`; add `?deep=1` to ping the database).
Dashboards cover API golden signals, web SSR latency, database connections, Redis memory and
queues, disk and memory, certificate expiry, and login attempts.

Minimum alert set:

| Alert | Condition | Severity |
|---|---|---|
| API error rate | 5xx > 2% for 5 minutes | Critical |
| API latency | p95 > 1.5s for 10 minutes | Warning |
| Service down | Health check failing 2 consecutive probes | Critical |
| Database connections | > 80% of max for 5 minutes | Warning |
| Disk usage | > 80% | Warning; > 90% critical |
| Certificate expiry | < 14 days remaining | Warning |
| Failed login spike | > 50 failed attempts in 10 minutes (any IP or account) | Warning |
| Backup job failure | Nightly job non-zero exit or missing dump | Critical |
| Container restarts | Any stateful service restarted | Warning |
| Queue depth | Export/mail queue age > 15 minutes | Warning (when workers ship features that use them) |

Log aggregation: container logs ship to a central store (Loki or ELK) with 30-day online
retention; logs must never contain secrets or personal data fields (enforced by review).

---

## 11. Go-Live Checklist

- [ ] All Phase 1–3 modules verified in staging, including Arabic RTL and English rendering
- [ ] `SECURITY.md` checklist reviewed; items marked "Planned" accepted explicitly or closed
- [ ] Antivirus upload scanning enabled (required before student/staff file uploads open)
- [ ] No demo data and `FAYA_DEMO_LOGINS` empty; `SETUP_KEY` removed; MFA enabled for all
      administrator accounts
- [ ] `AUTH_SECRET`, database, S3, and SMTP credentials generated fresh for production
- [ ] TLS certificates installed; external TLS check passed; HSTS active
- [ ] DNS TTL lowered and records verified for web, api, and public site
- [ ] `prisma db push` clean against the fresh PostgreSQL database (schema verified on PG 17 — P9-12); school created through `/setup`, demo seed never run
- [ ] First nightly backup produced and a restore drill completed successfully
- [ ] Prometheus/Grafana online; every alert in Section 10 tested once deliberately
- [ ] Log aggregation shipping; log content review passed (no secrets, no personal data)
- [ ] Rollback procedure rehearsed once (blue-green switch to the previous tag)
- [ ] Support rota and incident contact list published to the school administration
- [ ] UAT sign-off obtained from the school (full UAT completes with later phases)

---

## 12. Document Control

Owner: FAYA-Online-School engineering; reviewed at each release and before environment changes. Tracked via repository history and CHANGELOG.md.

### 2027-01-02 — U1: two-step sign-in and sessions that end

If the database already exists, run the change file once:
   `npx prisma db execute --file prisma/changes/2027-01-02-u1-sign-in.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma/changes/2027-01-02-u1-sign-in.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   No backfill: nobody has two-step sign-in yet, and existing sessions keep
   working (a token without a version counts as 0).

Lost phone with no recovery code left: run on the server
   `npx tsx scripts/reset-mfa.ts`
It asks for the e-mail address twice (to guard against typing mistakes),
switches two-step sign-in off for that account, deletes its recovery codes
and raises its session version (all their sessions end). It writes an audit
row and a console line — no code, key or secret is ever printed.

### 2027-01-02 — U2: the outbox

If the database already exists, run the change file once:
   `npx prisma db execute --file prisma/changes/2027-01-02-u2-outbox.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma/changes/2027-01-02-u2-outbox.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.
   The backfill gives every old delivery row a LEGACY dedupe key; old rows stay
   in the history exactly as they were. No other backfill is needed.

No new environment variables. The outbox sender runs inside the server
(`src/instrumentation-node.ts`, once a minute) — two servers at the same time
are fine; each row is claimed by exactly one of them.

### 2027-01-02 — U3: Resend (e-mail) and Meta (WhatsApp)

If the database already exists, run the change file once:
   `npx prisma db execute --file prisma/changes/2027-01-02-u3-providers.sqlite.sql --schema prisma/schema.prisma`
   (SQLite) or `npx prisma/changes/2027-01-02-u3-providers.postgresql.sql --schema prisma/schema.prisma`
   (PostgreSQL) — or `npx prisma db push` on a fresh one — then `npx prisma generate`.

New environment variables (see docs/MESSAGES.md for where each value comes
from and how to enter the two result addresses):
   RESEND_API_KEY, RESEND_WEBHOOK_SECRET,
   WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET,
   WHATSAPP_VERIFY_TOKEN, WHATSAPP_API_VERSION
A provider can be chosen on the integrations screen only when its variables
are set. The keys live in the environment only.

### 2027-01-02 — U4: hiding the areas a school does not use

No schema change: the hidden list lives in a Setting row (hidden_areas) and
the existing Setting table carries it. Nothing else to run — at first nothing
is hidden, so no school changes by the update.

### 2027-01-02 — U5: the three new roles

Existing databases get VICE_PRINCIPAL, EXAM_OFFICER and COUNSELOR by running
(idempotent — safe twice):
   `npx tsx prisma/changes/2026-12-31-vice-principal-counselor-exam-officer.ts`
A fresh database gets them from the seed. No schema change.

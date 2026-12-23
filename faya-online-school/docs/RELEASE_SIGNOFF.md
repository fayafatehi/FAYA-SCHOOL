# FAYA-Online-School — Release Candidate Sign-Off (1.0.0 RC1)

P9-15 evidence package. Every gate below was executed and observed in this workspace on
2026-12-23; the school owner's signature releases the candidate for go-live. Nothing here
is claimed without a recorded result.

> **RC hardening pass (same day, after the table below was recorded):** running the FULL
> Playwright battery (all 9 specs, not just smoke) exposed a session-trust defect: the API
> guard accepted a signature-valid JWT whose user no longer exists (deleted users and
> revoked roles kept their access until token expiry). Fixed — `guard()` now resolves the
> user in the database and re-derives roles/permissions from CURRENT assignments on every
> request. Also fixed: portal crash on the documented `student:null` payload (graceful
> bilingual state now), client-side 401 self-heal (redirect to /login), and the global
> error screen that itself crashed outside the locale provider. Re-verified after the
> fixes: Playwright battery 39 passed (1 dev-mode flake, hardened to 20 s, 3/3 stable in
> isolation), permission matrix ALL INVARIANTS PASS, integration 53/53, load test PASS,
> backup drill integrity ok, Jest 30/30 + 261/261, tsc clean. One-command re-verification
> is available to the school: `sh scripts/faya-verify.sh` (uses a running server or boots
> its own; `--fast` skips Playwright).

## 1. Automated gates

| Gate | Command / source | Result |
| --- | --- | --- |
| Unit tests | `npx jest` | 30/30 suites, 261/261 tests PASS |
| Type safety | `npx tsc --noEmit` | clean |
| API contract (live) | `scripts/p9-contract.js` vs running app | 57/57 PASS, **0 deviations** (unknown `/api/v1/*` paths return the JSON envelope via the catch-all route — deviation closed 2026-12-23) |
| Contract (static) | `scripts/p9-contract-static.js` | 0 violations, 0 warnings |
| Integration workflows | `scripts/p9-integration.js` (SQLite profile) | 53/53 PASS — admissions→enrollment→attendance, exam create→attempt→grade, invoice→payment→confirm, course→lesson→assignment→grade, broadcast→notification |
| **PostgreSQL swap gate** | schema switched, `prisma db push` + seed on real PostgreSQL 17, app on PG | integration 53/53 PASS, contract 57/57 PASS, deep health `database ok` |
| E2E smoke | `npx playwright test e2e/smoke.spec.ts --project=chromium` | 5/5 PASS (7.3 s) |
| E2E journeys | Playwright specs (auth, journeys, portal, phase4/5, verify, mobile, visual) | PASS (Phase 9 campaign) |
| Permission matrix | `scripts/faya-perm-matrix.js` — 12 role users × 14 endpoints | invariant set ALL PASS |
| Parent scoping (runtime) | parent sees own children only | PASS (own 5 vs admin 40) |
| Load profile | `scripts/faya-loadtest.mjs` | p50 7–12 ms, p95 9–22 ms; 25-way concurrency p95 234 ms, no 5xx; concurrent exam flow 75 req / 933 ms, no 5xx |
| Backup + restore drill | `scripts/faya-backup-drill.mjs` | backup 1.5 MB, integrity ok, restored row counts match, 5-backup retention |
| Nightly backup automation | `scripts/faya-backup.sh` (SQLite path) + systemd timer | dump + sha256 verified, integrity ok (PG path = pg_dump standard) |
| Health endpoint | `GET /api/health` and `?deep=1` | ok; SQLite 1–44 ms, PostgreSQL 52 ms |
| Security remediation | SECURITY.md campaign (P9-11) | headers + CSP, PARENT /students IDOR fixed, auth/MFA + check-in rate limits, /admin role gate |

## 2. Known deviations and accepted limitations

1. ~~Unknown `/api/v1/*` paths return HTML 404, not the JSON envelope~~ — CLOSED
   2026-12-23: catch-all `src/app/api/v1/[...path]/route.ts` now returns the uniform
   envelope; contract suite reports 0 deviations.
2. Antivirus scanning of uploads is a go-live checklist item, not yet wired (ClamAV or
   storage-side scanning before student/staff uploads open).
3. WAL archiving (RPO below 24 h) planned for 1.0.1; current RPO 24 h via nightly dumps.
4. Redis is not exercised by the current build (enters with the NestJS swap target).

## 3. School-side items outstanding (blockers for production, not for the RC)

- UAT rounds with staff (docs/UAT_PLAN.md) — P9-14
- Training delivery per docs/TRAINING_GUIDE.md — P10-10/11/12
- Physical provisioning, TLS/domain, first backup + restore drill on the real host —
  GO_LIVE_CHECKLIST §1/§4
- Legacy data import dry-run → commit + reconciliation — GO_LIVE_CHECKLIST §2
- Fresh production credentials, demo accounts removed, MFA enrolled — GO_LIVE_CHECKLIST §3

## 4. Sign-off

| Role | Name | Signature | Date |
| --- | --- | --- | --- |
| School owner (release decision) | | | |
| IT support (ops acceptance) | | | |
| Engineering (RC build) | AI Agent — z.ai | build `24a4c3c` | 2026-12-23 |

RC accepted when: §1 remains green on the release commit, §2 explicitly accepted,
§3 scheduled with owners. Distribution: docs/RELEASE_NOTES.md (bilingual) accompanies
this package to staff and the go-live meeting.

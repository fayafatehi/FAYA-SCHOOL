# FAYA-Online-School — Go-Live Checklist (P10-04/P10-07/P10-15)

Operational expansion of `DEPLOYMENT.md` §11. Owner per line is in brackets.
Nothing on this list may be marked done by assumption — each line needs evidence
(command output, screenshot, or signed acknowledgement).

## 0. Preconditions

- [ ] Phase 1–9 tracker items closed or explicitly accepted by the school owner [Owner]
- [ ] UAT rounds (docs/UAT_PLAN.md) completed with staff sign-off [School + IT]
- [ ] Blocking/high UAT defects fixed and re-verified [Engineering]

## 1. Infrastructure (P10-01…03)

- [ ] Server provisioned (2 vCPU / 4 GB minimum, 40 GB SSD, UTC+3 timezone) [IT]
- [ ] Docker + compose plugin installed; `deploy/docker-compose.yml` pulled to the host [IT]
- [ ] `.env` created from `.env.production.example` with freshly generated values [IT]
- [ ] `docker compose build` succeeds and `docker compose up -d` brings the stack green [IT]
- [ ] `curl -s https://faya.school/api/health` returns `{"ok":true,...}` [IT]
- [ ] `curl -s 'https://faya.school/api/health?deep=1'` shows `database.ok:true` [IT]

## 2. Data (P10-08/09)

- [ ] Legacy data cleaned and exported to the import templates (Download the template, on the screen /admin/import) [School]
- [ ] The school's own data comes in through the import screen (/admin/import): trial run first, then the import — classes, fees, staff, students, guardians [Engineering]
- [ ] Import done on the screen; imported counts reconciled against the source register [School]
- [ ] Financial records verified: invoice totals sampled against legacy ledger (P10-09) [School + Accountant]
- [ ] `prisma db push` clean against the fresh PostgreSQL database (schema verified on PG 17 — P9-12); demo seed NOT run on production [Engineering]

## 3. Security (P10-11 of SECURITY.md checklist)

- [ ] `AUTH_SECRET` rotated after final testing; all preview sessions invalidated [Engineering]
- [ ] Demo accounts removed/disabled; real staff accounts created with MFA enrolled [Admin]
- [ ] TLS certificate installed (Let's Encrypt); A-grade external TLS scan (e.g. SSL Labs) [IT]
- [ ] External vulnerability scan of the domain passed with no high/critical findings [IT]
- [ ] Upload antivirus scanning enabled (ClamAV or object-storage scanning) [IT]

## 4. Backups and monitoring (P10-05/06)

- [ ] `/etc/faya/backup.env` written; `faya-backup.timer` enabled (`systemctl enable --now`) [IT]
- [ ] First nightly backup produced and checksum verified [IT]
- [ ] Restore drill completed into an isolated database; restore time recorded < 2 h [IT]
- [ ] Prometheus/Grafana reachable; all 10 alerts in DEPLOYMENT.md §10 tested deliberately [IT]
- [ ] Off-site backup copy configured (second disk or cloud) [IT]

## 5. Smoke tests on production (P10-07)

Run against `https://faya.school` (set `SMOKE_BASE`):

- [ ] `node scripts/p9-contract-static.js` — 0 violations on the shipped image [Engineering]
- [ ] `SMOKE_BASE=https://faya.school node scripts/p9-contract.js` — contract PASS [Engineering]
- [ ] `SMOKE_BASE=https://faya.school node scripts/p9-integration.js` — workflows PASS [Engineering]
- [ ] `npx playwright test --project=chromium` against production URL — journeys PASS [QA]
- [ ] Manual: bilingual login, attendance QR check-in, one payment intent, one broadcast [Staff]

## 6. Launch (P10-14/15)

- [ ] Pilot cohort (one class + parents) active for ≥ 3 school days with feedback collected [School]
- [ ] Pilot feedback triaged; blocking items resolved [Engineering]
- [ ] Announce go-live to parents (bilingual message via the notification center) [School]
- [ ] Support channel live (docs/SUPPORT_PLAN.md); escalation contacts confirmed [School + IT]
- [ ] Rollback rehearsed once (previous image + database restore path) [IT]

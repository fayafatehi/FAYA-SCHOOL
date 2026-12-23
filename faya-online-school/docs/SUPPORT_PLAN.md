# FAYA-Online-School — Support and Maintenance Plan (P10-15/P10-16)

Handover document for the school's IT support once production goes live.

## 1. Support tiers

| Tier | Who | Scope | Response target |
| --- | --- | --- | --- |
| 1 | School front desk / admin assistant | Password resets, account unlocks, how-to questions from the user manual | Same school day |
| 2 | School IT support | Login/MFA issues, device/browser problems, permission changes, print/PDF issues, import runs | 4 working hours |
| 3 | Engineering contractor | Bugs, data corrections, new requirements, security incidents | 1 working day (critical: same day) |

Escalation path: Tier 1 → 2 → 3. Tier 2 keeps the log (below) and decides escalations.

## 2. Daily and weekly operations

- **Daily:** glance at Grafana "FAYA Golden Signals" (deploy/grafana-dashboard.json);
  confirm last night's backup exists in `BACKUP_DIR` with a matching `.sha256`.
- **Weekly:** review failed-login attempts report (admin → audit log) and notification
  delivery failures; check disk usage trend.
- **Monthly (mandatory):** restore drill — restore the newest dump into an isolated
  database, verify counts, record restore time (DEPLOYMENT.md §9). A backup that has
  not been restored is not considered a backup.
- **Quarterly:** user access review (deactivate leavers, verify MFA on all admin
  accounts); TLS certificate renewal check (auto-renew should handle it — verify).

## 3. Common procedures (Tier 1/2)

- **Account locked** (5 failed logins / 15 min): it self-unlocks; for urgent unlock use
  admin → Users → reset failed attempts (or wait 15 minutes).
- **Password reset:** admin → Users → generate reset; user changes it on next login.
- **MFA lost:** admin disables TOTP for the account, user re-enrols (SECURITY.md §4).
- **Report card / receipt verification questions:** the public /verify/<code> page is
  authoritative; QR codes are HMAC-signed and cannot be forged.
- **Data import:** use scripts/faya-import-students.mjs dry-run first; only `--commit`
  after the report shows zero invalid rows.

## 4. Incident response

Follow SECURITY.md §9 (contain → preserve → rotate/restore → report). Additional
operational notes:

1. **App down:** `docker compose -f deploy/docker-compose.yml ps` → check `web`
   health; `docker compose logs web --tail 100`. Restart after fixing; Nginx keeps
   serving static assets meanwhile.
2. **Database issue:** do not restart PostgreSQL before capturing logs; if restore is
   needed, use the newest verified dump (RTO target < 2 h).
3. **Security incident:** rotate `AUTH_SECRET` (invalidates all sessions), preserve
   audit logs, notify the school administration per contract.

## 5. Incident log template

Maintain `support/incident-log.md` with one line per incident:
`date | severity | summary | tier handled | resolution | time-to-resolve`.
Review monthly; recurring items become engineering tickets.

## 6. Maintenance windows

- Default window: Friday 20:00–22:00 (Asia/Aden), announced 48 h ahead via the
  notification center (bilingual).
- Zero-downtime deploys follow DEPLOYMENT.md §6 (blue/green image swap; migrations
  are backward-compatible first, destructive changes in a second deploy).

## 7. Handover acceptance (P10-16)

- [ ] IT support completed a supervised drill of every procedure in §3
- [ ] Grafana + alert routing verified with a deliberate test alert
- [ ] Backup + restore drill executed by IT (not engineering) unassisted
- [ ] Credentials stored in the school's secret manager; no secrets in chat/email
- [ ] This document reviewed and signed by the school owner

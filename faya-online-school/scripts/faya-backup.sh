#!/bin/sh
# FAYA-Online-School — nightly database backup with restore verification hook.
# PostgreSQL (production): pg_dump custom format + sha256 checksum + retention.
# SQLite (preview/dev):    VACUUM INTO copy of the single db file.
# Scheduled by deploy/systemd/faya-backup.timer (01:00 Asia/Aden).
# Restore verification is the monthly drill (scripts/faya-backup-drill.mjs for
# sqlite; pg_restore into an isolated database for postgres) — DEPLOYMENT.md §9.
set -eu

BACKUP_DIR="${BACKUP_DIR:-/var/backups/faya}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
DATABASE_URL="${DATABASE_URL:?DATABASE_URL must be set}"
STAMP="$(TZ=Asia/Aden date +%Y%m%d-%H%M)"

mkdir -p "$BACKUP_DIR"

case "$DATABASE_URL" in
  postgresql://*)
    OUT="$BACKUP_DIR/faya-$STAMP.dump"
    pg_dump -Fc --no-owner "$DATABASE_URL" > "$OUT"
    ;;
  file:*)
    DB_PATH="${DATABASE_URL#file:}"
    OUT="$BACKUP_DIR/faya-$STAMP.db"
    DB_SRC="$DB_PATH" DB_DST="$OUT" node <<'EOF'
const { DatabaseSync } = require("node:sqlite")
const db = new DatabaseSync(process.env.DB_SRC, { readOnly: true })
db.exec(`VACUUM INTO '${process.env.DB_DST}'`)
const check = db.prepare("PRAGMA integrity_check").get()
console.log("integrity:", check.integrity_check)
EOF
    ;;
  *)
    echo "Unsupported DATABASE_URL scheme for backup" >&2
    exit 2
    ;;
esac

sha256sum "$OUT" > "$OUT.sha256"

# Retention
find "$BACKUP_DIR" -name "faya-*" -mtime "+$RETENTION_DAYS" -delete

# Verify the checksum so a corrupted dump fails loudly.
sha256sum -c "$OUT.sha256" > /dev/null

echo "backup OK: $OUT ($(du -h "$OUT" | cut -f1))"

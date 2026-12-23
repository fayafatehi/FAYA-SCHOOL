#!/usr/bin/env node
/**
 * Phase 9 - P9-10 Backup and restore drill (SQLite via node:sqlite, Node >=22).
 * 1. VACUUM INTO a timestamped backup copy.
 * 2. integrity_check on the backup.
 * 3. Restore drill: copy the backup to a scratch file and re-verify integrity
 *    and row counts of key tables against the live DB.
 * Exit 0 only if every check passes.
 */
import { DatabaseSync } from "node:sqlite"
import { execSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const LIVE_DB = process.argv[2] || path.resolve("..", "db", "custom.db")
const BACKUP_DIR = path.resolve("..", "db", "backups")
const STAMP = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
const BACKUP = path.join(BACKUP_DIR, `faya-backup-${STAMP}.db`)
const RESTORE = `/tmp/faya-restore-test-${STAMP}.db`

fs.mkdirSync(BACKUP_DIR, { recursive: true })
for (const f of [BACKUP, RESTORE]) if (fs.existsSync(f)) fs.unlinkSync(f)

const tables = ["User", "Student", "Invoice", "ClassRoom", "AttendanceRecord", "GradeRecord"]
const counts = (db) =>
  Object.fromEntries(
    tables.map((t) => {
      const row = db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get()
      return [t, row.n]
    }),
  )

let failures = 0
const check = (name, ok, detail = "") => {
  if (!ok) failures++
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`)
}

const live = new DatabaseSync(LIVE_DB, { readOnly: true })
const liveCounts = counts(live)
console.log("live counts:", JSON.stringify(liveCounts))

// 1. Backup
live.exec(`VACUUM INTO '${BACKUP}'`)
check("VACUUM INTO backup", fs.existsSync(BACKUP) && fs.statSync(BACKUP).size > 0, `${(fs.statSync(BACKUP).size / 1024).toFixed(0)} KB`)

// 2. Integrity of backup
const bak = new DatabaseSync(BACKUP, { readOnly: true })
const ic = bak.prepare("PRAGMA integrity_check").get()
check("backup integrity_check", ic.integrity_check === "ok", ic.integrity_check)

// 3. Restore drill
fs.copyFileSync(BACKUP, RESTORE)
const rst = new DatabaseSync(RESTORE, { readOnly: true })
const ic2 = rst.prepare("PRAGMA integrity_check").get()
check("restored copy integrity_check", ic2.integrity_check === "ok", ic2.integrity_check)
const rstCounts = counts(rst)
const same = JSON.stringify(liveCounts) === JSON.stringify(rstCounts)
check("restored row counts match live", same, JSON.stringify(rstCounts))

// 4. Foreign-key sanity on restored copy
rst.exec("PRAGMA foreign_keys = ON")
// Student.userId is an optional 1:1 login link (nullable in schema); a real orphan
// is a non-null userId pointing at a missing user.
const orphans = rst.prepare("SELECT COUNT(*) AS n FROM Student s LEFT JOIN User u ON u.id = s.userId WHERE s.userId IS NOT NULL AND u.id IS NULL").get()
check("no orphaned students after restore", orphans.n === 0, `${orphans.n} orphans`)

// Housekeeping: keep the last 5 backups
const backups = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith("faya-backup-")).sort()
for (const old of backups.slice(0, -5)) fs.unlinkSync(path.join(BACKUP_DIR, old))
console.log(`backups retained: ${Math.min(backups.length, 5)}`)

console.log(failures === 0 ? "\nRESULT: DRILL PASS" : `\nRESULT: ${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)

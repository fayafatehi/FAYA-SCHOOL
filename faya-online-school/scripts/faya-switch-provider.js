#!/usr/bin/env node
/**
 * Switch the Prisma provider between the SQLite (preview/dev) and PostgreSQL
 * (production) profiles (P9-12 / P10-02 gate). The schema is identical apart
 * from provider + datasource url; env-based URLs are already in place.
 *
 * Usage:
 *   node scripts/faya-switch-provider.js postgres   # prod builds / migrations
 *   node scripts/faya-switch-provider.js sqlite     # back to preview default
 * Then: npx prisma generate  (and  npx prisma migrate deploy against prod)
 */
import fs from "node:fs"
import path from "node:path"

const SCHEMA = path.resolve(process.cwd(), "prisma", "schema.prisma")
const target = process.argv[2]
if (target !== "postgres" && target !== "sqlite") {
  console.error("Usage: node scripts/faya-switch-provider.js <postgres|sqlite>")
  process.exit(1)
}

let src = fs.readFileSync(SCHEMA, "utf8")
const providerRe = /provider\s*=\s*"(sqlite|postgresql)"/
if (!providerRe.test(src)) {
  console.error("Could not find the datasource provider line in schema.prisma")
  process.exit(1)
}
const current = providerRe.exec(src)[1]
if (current === (target === "postgres" ? "postgresql" : "sqlite")) {
  console.log(`provider already ${current} — nothing to do`)
  process.exit(0)
}
src = src.replace(providerRe, `provider = "${target === "postgres" ? "postgresql" : "sqlite"}"`)
fs.writeFileSync(SCHEMA, src)
console.log(`provider switched: ${current} -> ${target === "postgres" ? "postgresql" : "sqlite"}`)
console.log("next: npx prisma generate" + (target === "postgres" ? " && npx prisma migrate deploy (production DB)" : ""))

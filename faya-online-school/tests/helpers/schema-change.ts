/**
 * Checks a file in prisma/changes the way a school would run it: on a database
 * made from the schema as it was before the change.
 */
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

import { prismaCli, TEST_DATABASE_URL } from "./test-db"

const SCHEMA = path.resolve(__dirname, "../../prisma/schema.prisma")
const tmp = (name: string) => path.join(path.dirname(TEST_DATABASE_URL.replace("file:", "")), name)

/** Writes the schema without the given parts and returns its path. */
export function schemaWithout(parts: (string | RegExp)[], provider: "sqlite" | "postgresql" = "sqlite"): string {
  let text = readFileSync(SCHEMA, "utf8")
  for (const part of parts) {
    const next = text.replace(part, "")
    if (next === text) continue // a later strip may already have removed this
    text = next
  }
  const file = tmp(`old-${provider}-${parts.length}.prisma`)
  writeFileSync(file, text.replace(/^(\s*)provider = "(sqlite|postgresql)"/m, `$1provider = "${provider}"`))
  return file
}

export function createDatabaseFrom(schema: string): void {
  prismaCli("db", "push", "--skip-generate", "--schema", schema)
}

export function runChange(file: string): void {
  prismaCli("db", "execute", "--file", `prisma/changes/${file}`, "--schema", "prisma/schema.prisma")
}

/** What still differs between the test database and prisma/schema.prisma. Empty when nothing does. */
export function remainingDifference(): string {
  const sql = prismaCli("migrate", "diff", "--from-url", TEST_DATABASE_URL, "--to-schema-datamodel", "prisma/schema.prisma", "--script")
  return statements(sql).join("\n")
}

/** The statements PostgreSQL needs to go from `old` to the current schema, as Prisma writes them. */
export function postgresStatements(old: string): string[] {
  return statements(prismaCli("migrate", "diff", "--from-schema-datamodel", old, "--to-schema-datamodel", schemaWithout([], "postgresql"), "--script"))
}

export function changeStatements(file: string): string[] {
  return statements(readFileSync(path.resolve(__dirname, "../../prisma/changes", file), "utf8"))
}

/** One entry per change, with spacing removed and joined column additions split. */
function statements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((l) => !l.startsWith("--"))
    .join(" ")
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .flatMap((s) => {
      const add = /^(ALTER TABLE "\w+") (ADD COLUMN .*)$/.exec(s)
      return add ? add[2].split(/, (?=ADD COLUMN)/).map((c) => `${add[1]} ${c}`) : [s]
    })
    .sort()
}

/** Cuts whole domain sections (from the section's first comment line to the
 *  next domain header) out of the schema, then the small fragments. Used by
 *  the change tests of EARLIER sections, whose "before" schema must also
 *  lack the sections that came after them. */
export function schemaWithCuts(cuts: string[], parts: (string | RegExp)[], provider: "sqlite" | "postgresql" = "sqlite", cutToEof = false): string {
  let text = readFileSync(SCHEMA, "utf8")
  if (cutToEof && cuts.length > 0) {
    // Cut from the separator BEFORE the first section header to EOF — used
    // when the sections to remove run to the end of the file.
    const start = text.indexOf(cuts[0])
    if (start === -1) throw new Error(`section not found: ${cuts[0]}`)
    const before = text.lastIndexOf("\n// -----------------------------------------------------------------------------", start)
    text = text.slice(0, before)
  } else {
    for (const header of cuts) {
      const start = text.indexOf(header)
      if (start === -1) throw new Error(`section not found: ${header}`)
      // Sections are wrapped in separator lines on both sides — cut from the
      // separator BEFORE the header to the one after the section.
      const before = text.lastIndexOf("\n// -----------------------------------------------------------------------------", start)
      const next = text.indexOf("\n// -----------------------------------------------------------------------------", start + 1)
      text = next === -1 ? text.slice(0, before) : text.slice(0, before) + text.slice(next)
    }
  }
  for (const part of parts) {
    const next = text.replace(part, "")
    if (next === text) continue // a cut may already have removed this fragment
    text = next
  }
  const file = tmp(`cut-${provider}-${cuts.length}-${parts.length}.prisma`)
  writeFileSync(file, text.replace(/^(\s*)provider = "(sqlite|postgresql)"/m, `$1provider = "${provider}"`))
  return file
}

/** The statements PostgreSQL needs between two arbitrary schema datamodels —
 *  used by the change tests of sections that are no longer the last one. */
export function postgresStatementsBetween(from: string, to: string): string[] {
  return statements(prismaCli("migrate", "diff", "--from-schema-datamodel", from, "--to-schema-datamodel", to, "--script"))
}

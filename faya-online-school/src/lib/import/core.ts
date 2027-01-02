// What the five kinds of the import share: the columns, the answer of a
// trial, and the ONE way an import is written. A trial writes nothing. The
// import runs the same trial again INSIDE its transaction, on the same
// content with the same decisions, and writes only when the counts are the
// ones staff saw. The content of a file is never stored and never logged.
import { createHash } from "node:crypto"
import { Prisma, PrismaClient } from "@prisma/client"

import { foldName } from "@/lib/name-search"
import { nextReference } from "@/lib/seq"
import type { ParsedCsv } from "./reader"
import { importText, type NoteCode, type NoteParams } from "./texts"
import { CellFault } from "./values"

export type Tx = Prisma.TransactionClient
export type Client = Tx | PrismaClient

/** One sentence about a cell: its code and values, and the English words. */
export interface Note {
  column: string
  code: NoteCode
  params: NoteParams
  message: string
}
export interface RowFault extends Note {
  line: number
}

export interface PersonInfo {
  id: string
  number: string | null
  fullName: string
  fullNameAr: string | null
  className?: string | null
  classNameAr?: string | null
}

/** An existing guardian with the row's phone, as staff see them. */
export interface GuardianInfo {
  id: string
  fullName: string
  fullNameAr: string | null
  relationship: string
  phone: string
  hasLogin: boolean
  /** Blocked for one of their children: staff should look twice. */
  blocked: boolean
  sameName: boolean
  children: PersonInfo[]
}

export interface PersonQuestion {
  /** People in the school who may be the same. */
  matches: PersonInfo[]
  /** Or the earlier line of this file. */
  line: number | null
  choice: string | null
}
export interface GuardianQuestion {
  /** Same phone and same name give the same key, so one answer does for all. */
  key: string
  name: string
  phone: string
  matches: GuardianInfo[]
  choice: string | null
}

export interface RowResult {
  line: number
  /** new: will be imported. exists: already there. ask: waits for staff and
   *  is not imported. fault: has to be corrected. */
  status: "new" | "exists" | "ask" | "fault"
  faults: RowFault[]
  /** What differs from the record that is there. It is never rewritten. */
  differs: Note[]
  /** Fine, but staff should know (a repaired phone, no class). */
  remarks: Note[]
  person?: PersonQuestion
  guardians?: GuardianQuestion[]
}

export interface Counts {
  new: number
  exists: number
  faults: number
  undecided: number
}

/** Staff's decisions from the screen: by line, and by guardian key. */
export interface Choices {
  /** "new" or "skip" */
  row?: Record<string, string>
  /** "new" or "same:<guardian id>" */
  guardian?: Record<string, string>
}

export interface Trial<T = unknown> {
  counts: Counts
  rows: RowResult[]
  /** What to write, in file order: only the rows with status "new". */
  plan: { line: number; data: T }[]
  unknownColumns: string[]
  /** The column key of each column, null for one that is not imported. */
  columns: (string | null)[]
  headers: string[]
  /** The first three rows, for the question whether the names look right. */
  preview: string[][]
  /** Classes that have too few free seats for the file. */
  seats: { name: string; nameAr: string; missing: number }[]
  withoutClass: number
}

export const TEMPLATE_SENTINEL = "EXAMPLE-ROW"

export function note(column: string, code: NoteCode, params: NoteParams = {}): Note {
  return { column, code, params, message: importText(code, params) }
}

/** One form for comparing: folded, and without spaces. */
export const squash = (v: string | null | undefined) => foldName(v).replace(/ /g, "")

/** The same whole name, in English or in Arabic. */
export function sameName(a: { fullName: string | null; fullNameAr: string | null }, b: { fullName: string | null; fullNameAr: string | null }): boolean {
  const en = squash(a.fullName)
  const ar = squash(a.fullNameAr)
  return (en !== "" && en === squash(b.fullName)) || (ar !== "" && ar === squash(b.fullNameAr))
}

const foldHeader = (h: string) => foldName(h.replace(/[*_؟?:]/g, " "))

/** The file's titles to column keys, Arabic or English, in any order. A
 *  second column for the same key is named as not imported. */
export function mapColumns(headers: string[], variants: Record<string, string[]>): { columns: (string | null)[]; unknown: string[] } {
  const known = new Map<string, string>()
  for (const [key, names] of Object.entries(variants)) for (const n of names) known.set(foldHeader(n), key)
  const unknown: string[] = []
  const columns = headers.map((h, i) => {
    const key = known.get(foldHeader(h)) ?? null
    if (key && headers.findIndex((x) => known.get(foldHeader(x)) === key) === i) return key
    if (h.trim()) unknown.push(h.trim())
    return null
  })
  return { columns, unknown }
}

/** Reads one row: every fault of the row is kept, not only the first. */
export class RowReader {
  readonly faults: RowFault[] = []
  readonly remarks: Note[] = []
  readonly differs: Note[] = []
  private cells = new Map<string, string>()

  constructor(readonly line: number, row: string[], columns: (string | null)[]) {
    columns.forEach((key, i) => {
      if (key) this.cells.set(key, (row[i] ?? "").trim())
    })
  }

  text(key: string): string {
    return this.cells.get(key) ?? ""
  }
  fault(column: string, code: NoteCode, params: NoteParams = {}): void {
    this.faults.push({ line: this.line, ...note(column, code, params) })
  }
  remark(column: string, code: NoteCode, params: NoteParams = {}): void {
    this.remarks.push(note(column, code, params))
  }
  /** A text of limited length, or null. */
  short(key: string, max: number, min = 0): string | null {
    const v = this.text(key).replace(/\s+/g, " ")
    if (!v) return null
    if (v.length > max) this.fault(key, "TOO_LONG", { max })
    if (v.length < min) this.fault(key, "TOO_SHORT")
    return v
  }
  required(key: string, max: number, min = 1): string {
    const v = this.short(key, max, min)
    if (v === null) this.fault(key, "EMPTY")
    return v ?? ""
  }
  /** Parses a cell; a cell that cannot be read is a fault and gives null. */
  value<T>(key: string, parse: (raw: string) => T): T | null {
    try {
      return parse(this.text(key))
    } catch (e) {
      if (!(e instanceof CellFault)) throw e
      this.fault(key, e.code, e.params)
      return null
    }
  }
  optional<T>(key: string, parse: (raw: string) => T): T | null {
    return this.text(key) ? this.value(key, parse) : null
  }
  /** Notes what differs from the record that is there. An empty cell says nothing. */
  compare(key: string, there: string | number | null | undefined, file: string | number | null | undefined): void {
    if (file === null || file === undefined || file === "") return
    if (squash(String(there ?? "")) === squash(String(file))) return
    const params = { column: key, from: there ?? "-", to: file }
    this.differs.push(note(key, "DIFFERS", params))
  }
  result(status: RowResult["status"], questions: Pick<RowResult, "person" | "guardians"> = {}): RowResult {
    return { line: this.line, status: this.faults.length > 0 ? "fault" : status, faults: this.faults, differs: this.differs, remarks: this.remarks, ...questions }
  }
}

/** Starts a trial: the columns, and a stop when a required one is missing. */
export function openTrial<T>(parsed: ParsedCsv, variants: Record<string, string[]>, required: string[]): { trial: Trial<T>; rows: { line: number; row: RowReader }[] } {
  const { columns, unknown } = mapColumns(parsed.headers, variants)
  const trial: Trial<T> = {
    counts: { new: 0, exists: 0, faults: 0, undecided: 0 },
    rows: [], plan: [], unknownColumns: unknown, columns, headers: parsed.headers,
    preview: parsed.rows.slice(0, 3), seats: [], withoutClass: 0,
  }
  const missing = required.filter((key) => !columns.includes(key))
  if (missing.length > 0) {
    trial.counts.faults = parsed.rows.length
    trial.rows = [{ line: 1, status: "fault", faults: missing.map((c) => ({ line: 1, ...note(c, "COLUMN_MISSING") })), differs: [], remarks: [] }]
    return { trial, rows: [] }
  }
  const rows: { line: number; row: RowReader }[] = []
  parsed.rows.forEach((cells, i) => {
    const row = new RowReader(i + 2, cells, columns)
    if (cells.some((c) => c.trim() === TEMPLATE_SENTINEL)) {
      row.fault("", "EXAMPLE_ROW")
      add(trial, row.result("fault"))
    } else {
      rows.push({ line: i + 2, row })
    }
  })
  return { trial, rows }
}

/** Adds a row's answer to the trial; only a "new" row carries data. */
export function add<T>(trial: Trial<T>, result: RowResult, data?: T): void {
  trial.rows.push(result)
  if (result.status === "new") {
    trial.counts.new++
    trial.plan.push({ line: result.line, data: data as T })
  } else if (result.status === "exists") trial.counts.exists++
  else if (result.status === "ask") trial.counts.undecided++
  else trial.counts.faults++
}

/** The rows in file order (the example rows were added first). */
export function closeTrial<T>(trial: Trial<T>): Trial<T> {
  trial.rows.sort((a, b) => a.line - b.line)
  return trial
}

// ------------------------------------------------------------------ writing

export class ChangedError extends Error {
  constructor(readonly trial: Trial) {
    super("The result differs from the trial run")
  }
}
export class ImportRefused extends Error {
  constructor(readonly code: "HAS_FAULTS" | "NOTHING_NEW", readonly trial: Trial) {
    super(code)
  }
}

export interface Made {
  model: string
  recordId: string
}

/** The fields of a stored record, as one short hash: every column that holds
 *  something, apart from the clock. T5 compares it: another hash means that
 *  somebody changed the record after the import. */
export function recordHash(row: Record<string, unknown>): string {
  const fields = Object.keys(row)
    .filter((k) => k !== "createdAt" && k !== "updatedAt" && row[k] !== null && typeof row[k] !== "undefined")
    .sort()
    .map((k) => [k, row[k] instanceof Date ? (row[k] as Date).toISOString() : row[k]])
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex").slice(0, 32)
}

/** Lists are read and deleted in parts: a database takes only so many values
 *  in one question. */
export function inParts<T>(list: T[], size = 400): T[][] {
  const parts: T[][] = []
  for (let i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size))
  return parts
}

type Rows = { findMany: (args: unknown) => Promise<Record<string, unknown>[]> }
/** The records of one model by id. */
export async function recordsOf(client: Client, model: string, ids: string[]): Promise<Map<string, Record<string, unknown>>> {
  const found = new Map<string, Record<string, unknown>>()
  for (const part of inParts(ids)) {
    const rows = await (client as unknown as Record<string, Rows>)[model].findMany({ where: { id: { in: part } } })
    for (const r of rows) found.set(String(r.id), r)
  }
  return found
}

export async function nextImportNo(client: Client): Promise<string> {
  const prefix = `IMP-${new Date().getFullYear()}-`
  const jobs = await client.importJob.findMany({ select: { importNo: true } })
  let highest = 0
  for (const j of jobs) {
    const m = /^IMP-\d{4}-(\d+)$/.exec(j.importNo)
    if (m) highest = Math.max(highest, Number(m[1]))
  }
  return `${prefix}${String(highest + 1).padStart(4, "0")}`
}

export type ExpectedCounts = { new: number; exists: number; faults: number; undecided?: number }

const sameCounts = (a: Counts, b: ExpectedCounts) =>
  a.new === b.new && a.exists === b.exists && a.faults === b.faults && a.undecided === (b.undecided ?? 0)

/** Writes an import, all of it or nothing. The list of past imports gets a
 *  line only together with its records. */
export async function commitImport<T>(
  db: PrismaClient,
  args: {
    schoolId: string
    kind: string
    userId: string
    expected: ExpectedCounts
    onlyGood: boolean
    trial: (tx: Tx) => Promise<Trial<T>>
    write: (tx: Tx, plan: { line: number; data: T }[]) => Promise<Made[]>
  },
): Promise<{ importNo: string; counts: Counts }> {
  return nextReference(() =>
    db.$transaction(
      async (tx) => {
        const trial = await args.trial(tx)
        if (!sameCounts(trial.counts, args.expected)) throw new ChangedError(trial)
        if (trial.counts.faults > 0 && !args.onlyGood) throw new ImportRefused("HAS_FAULTS", trial)
        if (trial.plan.length === 0) throw new ImportRefused("NOTHING_NEW", trial)

        const made = await args.write(tx, trial.plan)
        const job = await tx.importJob.create({
          data: { schoolId: args.schoolId, importNo: await nextImportNo(tx), kind: args.kind, counts: JSON.stringify(trial.counts), status: "DONE", createdById: args.userId },
        })
        // The hash is taken from what is stored now, at the end of the import.
        for (const model of new Set(made.map((m) => m.model))) {
          const ids = made.filter((m) => m.model === model).map((m) => m.recordId)
          const stored = await recordsOf(tx, model, ids)
          for (const part of inParts(ids)) {
            await tx.importItem.createMany({ data: part.map((id) => ({ jobId: job.id, model, recordId: id, hash: recordHash(stored.get(id)!) })) })
          }
        }
        return { importNo: job.importNo, counts: trial.counts }
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 120_000 },
    ),
  )
}

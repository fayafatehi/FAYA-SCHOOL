// T5: taking an import back. A record goes only when nobody has used or
// changed it since the import:
// - it still has the hash it had at the end of the import (every column, not
//   only the name);
// - nobody has given it a login;
// - no other table points at it, apart from records of the same import. The
//   tables are read from Prisma's own description of the schema, so a new
//   table is covered by itself. Columns that hold an id without a relation
//   are listed below.
// The preview and the press build the same plan. The press builds it again
// inside one Serializable transaction, and deletes only when it is the plan
// that staff saw.
import { Prisma, PrismaClient } from "@prisma/client"
import fs from "node:fs"
import path from "node:path"

import { nextReference } from "@/lib/seq"
import { inParts, recordHash, recordsOf, type Client } from "./core"
import { importText, modelText, type NoteCode, type NoteParams } from "./texts"

export interface UndoRow {
  model: string
  recordId: string
  /** The record's own number: a student number, a class, a fee code. Never a name of a person. */
  label: string
  canGo: boolean
  code: NoteCode | null
  /** For USED: the tables and how many of their records point here. */
  uses: { model: string; count: number }[]
  /** The reason in English words. */
  reason: string
}

export interface UndoPreview {
  jobId: string
  importNo: string
  kind: string
  status: string
  go: UndoRow[]
  stay: UndoRow[]
}

/** What the preview showed. The press carries it back. */
export interface UndoExpectedPlan {
  go: { model: string; recordId: string }[]
  stay: { model: string; recordId: string }[]
}

interface Dependent {
  model: string
  field: string
}

/** Columns that hold an id but have no relation in the schema. */
const SCALAR_FKS: (Dependent & { target: string })[] = [
  { model: "ConsentAnswer", field: "studentId", target: "Student" },
  { model: "ConsentAnswer", field: "guardianId", target: "Guardian" },
  { model: "AbsenceNotice", field: "guardianId", target: "Guardian" },
  { model: "BookLoan", field: "employeeId", target: "Employee" },
]

let RELATIONS: Map<string, Dependent[]> | null = null

/** Every relation of the schema, by the model it points at: from Prisma's own
 *  description, or from the schema file where that is not loaded (jest). */
function relations(): Map<string, Dependent[]> {
  if (RELATIONS) return RELATIONS
  const map = new Map<string, Dependent[]>()
  const put = (target: string, d: Dependent) => map.set(target, [...(map.get(target) ?? []), d])
  type Field = { kind: string; type: string; relationFromFields?: readonly string[] }
  const models = (Prisma as unknown as { dmmf?: { datamodel?: { models?: { name: string; fields: Field[] }[] } } }).dmmf?.datamodel?.models ?? []
  for (const m of models) {
    for (const f of m.fields) if (f.kind === "object") for (const field of f.relationFromFields ?? []) put(f.type, { model: m.name, field })
  }
  if (map.size === 0) {
    for (let dir = __dirname, i = 0; i < 8 && map.size === 0; dir = path.dirname(dir), i++) {
      const file = path.join(dir, "prisma", "schema.prisma")
      if (!fs.existsSync(file)) continue
      for (const [, name, body] of fs.readFileSync(file, "utf8").matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
        for (const [, target, fields] of body.matchAll(/^\s+\w+\s+(\w+)\??\s+@relation\([^)]*?fields:\s*\[([^\]]+)\]/gm)) {
          for (const field of fields.split(",")) put(target, { model: name, field: field.trim() })
        }
      }
    }
  }
  // Without the list nothing would seem used, and everything would go.
  if (!map.has("Student")) throw new Error("The tables of the schema could not be read, so nothing can be taken back")
  RELATIONS = map
  return map
}

/** Every column that points at this model. */
export function dependentsOf(target: string): Dependent[] {
  const out = [...(relations().get(target) ?? [])]
  for (const s of SCALAR_FKS) if (s.target === target && !out.some((o) => o.model === s.model && o.field === s.field)) out.push({ model: s.model, field: s.field })
  return out
}

type AnyTable = {
  findMany: (args: unknown) => Promise<Record<string, unknown>[]>
  deleteMany: (args: unknown) => Promise<{ count: number }>
}
const table = (client: Client, model: string) => (client as unknown as Record<string, AnyTable>)[model]

/** What goes first, so that nothing points at a record that is deleted. */
const ORDER = ["StudentGuardian", "Enrollment", "Student", "Guardian", "FeeStructure", "FeeType", "ClassRoom", "Employee"]

const keyOf = (r: { model: string; recordId: string }) => `${r.model}:${r.recordId}`

type Reason = { code: NoteCode; uses?: { model: string; count: number }[] }

/** Decides every record of the import: what would go, what has to stay, and why. */
export async function undoPreview(client: Client, jobId: string): Promise<UndoPreview> {
  const job = await client.importJob.findUnique({ where: { id: jobId } })
  if (!job) throw new Error("NOT_FOUND")
  const items = await client.importItem.findMany({ where: { jobId } })
  const mine = new Set(items.map(keyOf))
  const stored = new Map<string, Record<string, unknown>>()
  const reasons = new Map<string, Reason>()
  const keep = (key: string, reason: Reason) => {
    if (mine.has(key) && !reasons.has(key)) reasons.set(key, reason)
  }

  const models = [...new Set(items.map((i) => i.model))]
  for (const model of models) {
    const own = items.filter((i) => i.model === model)
    const ids = own.map((i) => i.recordId)
    const rows = await recordsOf(client, model, ids)
    for (const item of own) {
      const row = rows.get(item.recordId)
      if (!row) {
        keep(keyOf(item), { code: "GONE" })
        continue
      }
      stored.set(keyOf(item), row)
      if (row.userId) keep(keyOf(item), { code: "LOGIN" })
      else if (recordHash(row) !== item.hash) keep(keyOf(item), { code: "CHANGED" })
    }
    // Who points at these records, apart from the import itself?
    const used = new Map<string, Map<string, number>>()
    for (const dep of dependentsOf(model)) {
      for (const part of inParts(ids)) {
        const users = await table(client, dep.model).findMany({ where: { [dep.field]: { in: part } }, select: { id: true, [dep.field]: true } })
        for (const u of users) {
          if (mine.has(`${dep.model}:${String(u.id)}`)) continue
          const at = String(u[dep.field])
          const counts = used.get(at) ?? new Map<string, number>()
          counts.set(dep.model, (counts.get(dep.model) ?? 0) + 1)
          used.set(at, counts)
        }
      }
    }
    for (const [id, counts] of used) keep(`${model}:${id}`, { code: "USED", uses: [...counts].map(([m, count]) => ({ model: m, count })) })
  }

  // An amount for a grade has no table that points at it: an invoice of a
  // child in that grade for that fee is its use.
  for (const item of items.filter((i) => i.model === "FeeStructure")) {
    const s = stored.get(keyOf(item))
    if (!s || reasons.has(keyOf(item))) continue
    const billed = await client.invoiceItem.findFirst({
      where: { feeTypeId: String(s.feeTypeId), invoice: { student: { enrollments: { some: { academicYearId: String(s.academicYearId), classRoom: { gradeLevelId: String(s.gradeLevelId) } } } } } },
      select: { id: true },
    })
    if (billed) keep(keyOf(item), { code: "INVOICED" })
  }

  // What belongs together stays together. A place in a class and a link to a
  // guardian follow the child, or the guardian when the child was there
  // before. What a record that stays points at stays with it.
  const followers = items.filter((i) => i.model === "StudentGuardian" || i.model === "Enrollment")
  for (let before = -1; before !== reasons.size; ) {
    before = reasons.size
    for (const f of followers) {
      const row = stored.get(keyOf(f))
      if (!row) continue
      const child = `Student:${String(row.studentId)}`
      const guardian = `Guardian:${String(row.guardianId)}`
      const leader = mine.has(child) ? child : guardian
      if (reasons.has(leader)) keep(keyOf(f), { code: "WITH_OTHER" })
      // A link or a place that staff changed is a change to the child.
      if (reasons.has(keyOf(f))) {
        keep(child, { code: "CHANGED" })
        keep(guardian, { code: "WITH_OTHER" })
      }
    }
    for (const model of models) {
      for (const dep of dependentsOf(model)) {
        for (const i of items) {
          if (i.model !== dep.model || !reasons.has(keyOf(i)) || reasons.get(keyOf(i))!.code === "GONE") continue
          const at = stored.get(keyOf(i))?.[dep.field]
          if (at) keep(`${model}:${String(at)}`, { code: "WITH_OTHER" })
        }
      }
    }
  }

  const numberOf = (model: string, row: Record<string, unknown> | undefined): string => {
    if (!row) return ""
    const child = stored.get(`Student:${String(row.studentId)}`)
    return String(row.studentNo ?? row.employeeNo ?? row.code ?? (model === "ClassRoom" ? row.name : null) ?? child?.studentNo ?? "")
  }
  const go: UndoRow[] = []
  const stay: UndoRow[] = []
  for (const item of items) {
    const reason = reasons.get(keyOf(item))
    const uses = reason?.uses ?? []
    const params: NoteParams = { value: uses.map((u) => `${modelText(u.model, "en")} (${u.count})`).join(", ") }
    const row: UndoRow = {
      model: item.model, recordId: item.recordId, label: numberOf(item.model, stored.get(keyOf(item))),
      canGo: !reason, code: reason?.code ?? null, uses, reason: reason ? importText(reason.code, params) : "",
    }
    ;(reason ? stay : go).push(row)
  }
  return { jobId: job.id, importNo: job.importNo, kind: job.kind, status: job.status, go, stay }
}

function samePlan(expected: UndoExpectedPlan, now: UndoPreview): boolean {
  const list = (rows: { model: string; recordId: string }[]) => rows.map(keyOf).sort().join("\n")
  return list(expected.go) === list(now.go) && list(expected.stay) === list(now.stay)
}

export class ChangedBetweenError extends Error {
  constructor(readonly preview: UndoPreview) {
    super("The records changed between the preview and the confirmation")
  }
}
export class NothingToTakeBackError extends Error {
  constructor(readonly preview: UndoPreview) {
    super("Every record of this import is in use")
  }
}

/** Takes the import back: the plan again, then the records, in one transaction. */
export async function takeBack(db: PrismaClient, jobId: string, reason: string, expected: UndoExpectedPlan): Promise<{ importNo: string; kind: string; status: string; go: number; stay: number }> {
  return nextReference(() =>
    db.$transaction(
      async (tx) => {
        const now = await undoPreview(tx, jobId)
        if (now.status !== "DONE" || !samePlan(expected, now)) throw new ChangedBetweenError(now)
        if (now.go.length === 0) throw new NothingToTakeBackError(now)

        const models = [...new Set(now.go.map((r) => r.model))]
        if (models.some((m) => !ORDER.includes(m))) throw new Error("This import holds a record that cannot be taken back")
        for (const model of ORDER) {
          const ids = now.go.filter((r) => r.model === model).map((r) => r.recordId)
          for (const part of inParts(ids)) {
            const gone = await table(tx, model).deleteMany({ where: { id: { in: part } } })
            if (gone.count !== part.length) throw new ChangedBetweenError(await undoPreview(tx, jobId))
          }
        }
        const status = now.stay.length === 0 ? "TAKEN_BACK" : "PARTLY_TAKEN_BACK"
        const claimed = await tx.importJob.updateMany({ where: { id: jobId, status: "DONE" }, data: { status, reason } })
        if (claimed.count !== 1) throw new ChangedBetweenError(now)
        return { importNo: now.importNo, kind: now.kind, status, go: now.go.length, stay: now.stay.length }
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 120_000 },
    ),
  )
}

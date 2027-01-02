// T5: taking back an import. A record can go only when nobody has used or
// changed it since: the searchName recorded at import time is still the same
// (a name correction stays), and NO other table points to it — apart from
// rows the SAME import made, which go with it. The dependents are discovered
// from the schema file (so the next new relation is covered automatically)
// plus the scalar FK columns that carry no relation field.
//
// The preview decides every row of the import: the rows that ARE the import
// (children, employees, classes, fee structures) first, then the guardian
// links (they follow their child), then the guardians (they follow the
// children the import made — a guardian a staying child still uses stays
// with it). The confirmation rebuilds the SAME plan inside one Serializable
// transaction and answers 409 CHANGED with the fresh plan when it differs
// from the plan the screen showed the user — nothing is deleted then.
import { Prisma, PrismaClient } from "@prisma/client"
import fs from "node:fs"
import path from "node:path"

import { nextReference } from "@/lib/seq"

type Client = Prisma.TransactionClient | PrismaClient

export interface UndoRow {
  model: string
  recordId: string
  canGo: boolean
  /** Why a record stays — numbers and reasons only, never names. */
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

/** What the screen's preview showed — the confirmation carries it back, and
 *  a difference means the records moved between the two presses. */
export interface UndoExpectedPlan {
  go: { model: string; recordId: string }[]
  stay: { model: string; recordId: string }[]
}

/** Scalar FK columns with no Prisma relation field (checked by hand against the schema). */
const SCALAR_FKS: { model: string; field: string; target: string }[] = [
  { model: "ConsentAnswer", field: "studentId", target: "Student" },
  { model: "ConsentAnswer", field: "guardianId", target: "Guardian" },
  { model: "AbsenceNotice", field: "guardianId", target: "Guardian" },
  { model: "BookLoan", field: "employeeId", target: "Employee" },
]

/** The rows that ARE the import, per kind: guardians of a students import
 *  travel with their child, links of a guardians import with the guardian. */
const PARENT_MODEL_OF: Record<string, string> = {
  classes: "ClassRoom",
  fees: "FeeStructure",
  staff: "Employee",
  students: "Student",
  guardians: "Guardian",
}

/** Every model+fkField that points at targetModel: Prisma.dmmf in the real
 *  server runtime, the schema file in jest, plus the scalar FK columns that
 *  carry no Prisma relation field. */
let SCHEMA_DEPS: Map<string, { model: string; field: string }[]> | null = null

function schemaDependents(): Map<string, { model: string; field: string }[]> {
  if (SCHEMA_DEPS) return SCHEMA_DEPS
  const map = new Map<string, { model: string; field: string }[]>()
  // 1) Prisma.dmmf — populated in the real server runtime (the built output
  //    does not always carry prisma/schema.prisma next to the chunks).
  type DmmfField = { kind: string; type: string; relationFromFields?: string[] }
  type DmmfModel = { name: string; fields: DmmfField[] }
  const models =
    (Prisma as unknown as { dmmf?: { datamodel?: { models?: DmmfModel[] } } }).dmmf?.datamodel?.models ?? []
  for (const m of models) {
    for (const f of m.fields ?? []) {
      if (f.kind === "object" && Array.isArray(f.relationFromFields) && f.relationFromFields.length === 1) {
        const target = String(f.type)
        const list = map.get(target) ?? []
        list.push({ model: m.name, field: f.relationFromFields[0] })
        map.set(target, list)
      }
    }
  }
  // 2) The jest runtime leaves dmmf empty — parse prisma/schema.prisma
  //    instead, walking up from this module's directory.
  if (map.size === 0) {
    let dir = __dirname
    let text: string | null = null
    for (let i = 0; i < 8 && !text; i++) {
      const candidate = path.resolve(dir, "prisma", "schema.prisma")
      try {
        text = fs.readFileSync(candidate, "utf8")
      } catch {
        dir = path.resolve(dir, "..")
      }
    }
    if (text) {
      const modelRe = /model (\w+) \{([^}]*)\}/g
      let m: RegExpExecArray | null
      while ((m = modelRe.exec(text)) !== null) {
        const modelName = m[1]
        const body = m[2]
        const fieldRe = /(\w+)\s+(\w+)\??\s+@relation\([^)]*fields:\s*\[(\w+)\]/g
        let f: RegExpExecArray | null
        while ((f = fieldRe.exec(body)) !== null) {
          const target = f[2]
          const fk = f[3]
          const list = map.get(target) ?? []
          list.push({ model: modelName, field: fk })
          map.set(target, list)
        }
      }
    }
  }
  SCHEMA_DEPS = map
  return map
}


/** Every model+fkField that points at targetModel: from the schema plus the scalar list. */
export function dependentsOf(targetModel: string): { model: string; field: string }[] {
  const out: { model: string; field: string }[] = []
  const deps = schemaDependents().get(targetModel) ?? []
  for (const d of deps) out.push(d)
  for (const scalar of SCALAR_FKS) {
    if (scalar.target === targetModel && !out.some((o) => o.model === scalar.model && o.field === scalar.field)) {
      out.push({ model: scalar.model, field: scalar.field })
    }
  }
  return out
}

async function rowExists(client: Client, model: string, recordId: string): Promise<boolean> {
  const delegate = (client as unknown as Record<string, { findUnique: (a: unknown) => Promise<unknown> }>)[model]
  if (!delegate?.findUnique) return false
  const row = await delegate.findUnique({ where: { id: recordId } })
  return row !== null
}

/** The name-hash compare: the folded searchName recorded at import time.
 *  Only rows that carry a searchName (people) have a name snapshot at all. */
function snapshotChanged(itemHash: string, row: Record<string, unknown>): boolean {
  const snapshot = itemHash.split("|")[1] ?? ""
  if (!snapshot || !("searchName" in row)) return false
  const current = String(row.searchName ?? "").split(" ").slice(0, 2).join(" ")
  return current !== snapshot
}

async function countDependents(
  client: Client,
  model: string,
  recordId: string,
  allowedMade: Set<string>,
): Promise<{ blockers: string[] }> {
  const blockers: string[] = []
  for (const dep of dependentsOf(model)) {
    const delegate = (client as unknown as Record<string, { findMany?: (a: unknown) => Promise<Record<string, string>[]> }>)[dep.model]
    if (!delegate?.findMany) continue
    const rows = await delegate.findMany({ where: { [dep.field]: recordId }, select: { id: true } })
    for (const r of rows) {
      // T4: the enrolment is written TOGETHER with the student by the same
      // import (putChildInClass) — it goes with the student.
      if (dep.model === "Enrollment" && dep.field === "studentId" && allowedMade.has(`Student:${recordId}`)) {
        continue
      }
      const key = `${dep.model}:${r.id}`
      if (!allowedMade.has(key)) blockers.push(`${dep.model}#${String(r.id).slice(-6)}`)
    }
  }
  return { blockers }
}

/** Builds the preview: what would go, what has to stay, and why. Runs inside
 *  the take-back transaction too (the client argument is the transaction). */
export async function undoPreview(db: PrismaClient, jobId: string): Promise<UndoPreview> {
  const job = await db.importJob.findUnique({ where: { id: jobId } })
  if (!job) throw new Error("NOT_FOUND")
  const items = await db.importItem.findMany({ where: { jobId: job.id } })
  const allowedMade = new Set(items.map((it) => `${it.model}:${it.recordId}`))
  const go: UndoRow[] = []
  const stay: UndoRow[] = []
  const decisions = new Map<string, UndoRow>()
  const decide = (row: UndoRow) => {
    decisions.set(`${row.model}:${row.recordId}`, row)
    ;(row.canGo ? go : stay).push(row)
  }
  const delegateOf = (model: string) =>
    (db as unknown as Record<string, { findUnique: (a: unknown) => Promise<Record<string, unknown> | null>; findMany?: (a: unknown) => Promise<Record<string, unknown>[]> }>)[model]

  // Pass 1 — the rows that ARE the import.
  for (const item of items) {
    if (item.model === "Guardian" || item.model === "StudentGuardian") continue
    if (!(await rowExists(db, item.model, item.recordId))) {
      decide({ model: item.model, recordId: item.recordId, canGo: false, reason: "Already gone" })
      continue
    }
    const row = await delegateOf(item.model).findUnique({ where: { id: item.recordId } })
    if (!row) {
      decide({ model: item.model, recordId: item.recordId, canGo: false, reason: "Already gone" })
      continue
    }
    if (snapshotChanged(item.hash, row)) {
      decide({ model: item.model, recordId: item.recordId, canGo: false, reason: "Changed since the import" })
      continue
    }
    const { blockers } = await countDependents(db, item.model, item.recordId, allowedMade)
    if (blockers.length > 0) {
      decide({ model: item.model, recordId: item.recordId, canGo: false, reason: `Used by: ${blockers.join(", ")}` })
    } else {
      decide({ model: item.model, recordId: item.recordId, canGo: true, reason: "" })
    }
  }

  // Pass 2 — the guardian links follow their child: the child goes, the link
  // goes; the child stays, the link stays with the same reason.
  for (const item of items) {
    if (item.model !== "StudentGuardian") continue
    if (!(await rowExists(db, item.model, item.recordId))) {
      decide({ model: item.model, recordId: item.recordId, canGo: false, reason: "Already gone" })
      continue
    }
    const link = await delegateOf(item.model).findUnique({ where: { id: item.recordId } })
    if (!link) {
      decide({ model: item.model, recordId: item.recordId, canGo: false, reason: "Already gone" })
      continue
    }
    const child = decisions.get(`Student:${String(link.studentId)}`)
    if (child) {
      decide({ model: item.model, recordId: item.recordId, canGo: child.canGo, reason: child.reason })
      continue
    }
    decide({ model: item.model, recordId: item.recordId, canGo: true, reason: "" })
  }

  // Pass 3 — the guardians the import made follow the children: a guardian a
  // staying child still uses stays with it.
  for (const item of items) {
    if (item.model !== "Guardian") continue
    if (!(await rowExists(db, "Guardian", item.recordId))) {
      decide({ model: item.model, recordId: item.recordId, canGo: false, reason: "Already gone" })
      continue
    }
    const row = await delegateOf("Guardian").findUnique({ where: { id: item.recordId } })
    if (row && snapshotChanged(item.hash, row)) {
      decide({ model: item.model, recordId: item.recordId, canGo: false, reason: "Changed since the import" })
      continue
    }
    const links = (await delegateOf("StudentGuardian").findMany?.({ where: { guardianId: item.recordId }, select: { studentId: true } })) ?? []
    const keptBy = links
      .map((l) => decisions.get(`Student:${String(l.studentId)}`))
      .filter((d): d is UndoRow => !!d && !d.canGo && d.reason !== "Already gone")
    if (keptBy.length > 0) {
      decide({
        model: item.model,
        recordId: item.recordId,
        canGo: false,
        reason: `Used by: ${keptBy.map((d) => `Student#${d.recordId.slice(-6)}`).join(", ")}`,
      })
      continue
    }
    const { blockers } = await countDependents(db, "Guardian", item.recordId, allowedMade)
    if (blockers.length > 0) {
      decide({ model: item.model, recordId: item.recordId, canGo: false, reason: `Used by: ${blockers.join(", ")}` })
    } else {
      decide({ model: item.model, recordId: item.recordId, canGo: true, reason: "" })
    }
  }

  return { jobId: job.id, importNo: job.importNo, kind: job.kind, status: job.status, go, stay }
}

function samePlan(expected: UndoExpectedPlan, current: UndoPreview): boolean {
  const keys = (rows: { model: string; recordId: string }[]) => rows.map((r) => `${r.model}:${r.recordId}`).sort()
  const eq = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i])
  return eq(keys(expected.go), keys(current.go)) && eq(keys(expected.stay), keys(current.stay))
}

export class ChangedBetweenError extends Error {
  constructor(readonly preview: UndoPreview) {
    super("The records changed between the preview and the confirmation")
  }
}

/** The take-back: one Serializable transaction that rebuilds the plan, agrees
 *  with the preview the screen showed (409 CHANGED otherwise) and deletes. */
export async function takeBack(
  db: PrismaClient,
  jobId: string,
  userId: string,
  reason: string,
  expected?: UndoExpectedPlan,
): Promise<{ importNo: string; status: string; go: number; stay: number }> {
  return nextReference(async () => {
    return db.$transaction(
      async (tx) => {
        // Every re-check runs on the TRANSACTION's client: the global client
        // would wait forever for the one connection this transaction holds.
        const previewNow = () => undoPreview(tx as unknown as PrismaClient, jobId)
        const job = await tx.importJob.findUnique({ where: { id: jobId } })
        if (!job) throw new Error("NOT_FOUND")
        if (job.status !== "DONE") throw new ChangedBetweenError(await previewNow())

        // The plan as it is NOW. When the screen's preview showed something
        // else, somebody used or changed a record in between: 409 CHANGED
        // with the fresh plan, nothing deleted.
        const current = await previewNow()
        if (expected && !samePlan(expected, current)) throw new ChangedBetweenError(current)

        const items = await tx.importItem.findMany({ where: { jobId } })
        const allowedMade = new Set(items.map((it) => `${it.model}:${it.recordId}`))
        const parentModel = PARENT_MODEL_OF[job.kind] ?? "Student"
        const parents = items.filter((it) => it.model === parentModel)
        const planGo = new Set(current.go.map((r) => `${r.model}:${r.recordId}`))
        let gone = 0
        let stayed = 0
        let linksGone = 0
        let guardiansGone = 0
        const deleteOf = (model: string) =>
          (tx as unknown as Record<string, { delete: (a: unknown) => Promise<unknown> }>)[model]

        for (const item of parents) {
          if (!planGo.has(`${item.model}:${item.recordId}`)) {
            stayed++
            continue
          }
          if (!(await rowExists(tx, item.model, item.recordId))) {
            stayed++
            continue
          }
          const row = await (tx as unknown as Record<string, { findUnique: (a: unknown) => Promise<Record<string, unknown> | null> }>)[item.model].findUnique({ where: { id: item.recordId } })
          if (!row || snapshotChanged(item.hash, row)) {
            stayed++
            continue
          }
          const { blockers } = await countDependents(tx, item.model, item.recordId, allowedMade)
          if (blockers.length > 0) {
            stayed++
            continue
          }
          if (item.model === "Student") {
            // The enrolment written together with the child (putChildInClass)
            // and the child's guardian links go first; then the guardians the
            // import made — the ones a staying child still uses stay.
            await tx.enrollment.deleteMany({ where: { studentId: item.recordId } })
            const links = await tx.studentGuardian.deleteMany({ where: { studentId: item.recordId } })
            linksGone += links.count
            for (const gi of items) {
              if (gi.model !== "Guardian" || !planGo.has(`Guardian:${gi.recordId}`)) continue
              if (!(await rowExists(tx, "Guardian", gi.recordId))) continue
              const stillLinked = await tx.studentGuardian.count({ where: { guardianId: gi.recordId } })
              if (stillLinked > 0) continue
              await deleteOf("Guardian").delete({ where: { id: gi.recordId } })
              guardiansGone++
            }
          }
          // Rows the same import made that point at this record go with it.
          for (const dep of dependentsOf(item.model)) {
            const depDelegate = (tx as unknown as Record<string, { findMany?: (a: unknown) => Promise<Record<string, string>[]>; delete?: (a: unknown) => Promise<unknown> }>)[dep.model]
            if (!depDelegate?.findMany || !depDelegate?.delete) continue
            const depRows = await depDelegate.findMany({ where: { [dep.field]: item.recordId }, select: { id: true } })
            for (const dr of depRows) {
              if (allowedMade.has(`${dep.model}:${dr.id}`)) {
                await depDelegate.delete({ where: { id: dr.id } })
                if (dep.model === "StudentGuardian") linksGone++
              }
            }
          }
          await deleteOf(item.model).delete({ where: { id: item.recordId } })
          gone++
        }
        if (gone + stayed !== parents.length) {
          throw new ChangedBetweenError(await previewNow())
        }
        const status = current.stay.length === 0 ? "TAKEN_BACK" : "PARTLY_TAKEN_BACK"
        await tx.importJob.updateMany({
          where: { id: jobId, status: "DONE" },
          data: { status, reason: reason.trim() },
        })
        void userId
        const goCount = gone + guardiansGone + linksGone
        return { importNo: job.importNo, status, go: goCount, stay: items.length - goCount }
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 120_000 }
    )
  })
}

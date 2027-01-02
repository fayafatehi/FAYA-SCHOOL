// T3: the import API — one route for every kind. The trial writes nothing.
// The import runs the same trial again inside its transaction. The content
// of the file is never stored and never logged: the log gets the kind, the
// counts and the import number.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { commitImport, ChangedError, ImportRefused, type Choices, type Made, type Trial, type Tx, type Client } from "@/lib/import/core"
import { trialClasses, trialFees, writeClasses, writeFees } from "@/lib/import/kinds"
import { hasGuardianColumns, trialGuardians, trialStaff, trialStudents, writeGuardians, writeStaff, writeStudents } from "@/lib/import/people"
import { IMPORT_KINDS, IMPORT_PERMISSIONS, isImportKind, type ImportKind } from "@/lib/import/permissions"
import { IMPORT_MAX_BYTES, ImportTooBigError, NotATextFileError, readImportBytes, readImportText, type ParsedCsv } from "@/lib/import/reader"
import { staffHasPermission } from "@/lib/student-access"

const bodySchema = z.object({
  // The file's bytes, base64 (the screen reads the file), OR pasted text.
  bytesBase64: z.string().optional(),
  text: z.string().optional(),
  mode: z.enum(["trial", "commit"]).default("trial"),
  expected: z.object({ new: z.number(), exists: z.number(), faults: z.number(), undecided: z.number().optional() }).optional(),
  onlyGood: z.boolean().default(false),
  choices: z.object({ row: z.record(z.string(), z.string()).optional(), guardian: z.record(z.string(), z.string()).optional() }).optional(),
})

interface Job {
  trial: (client: Client) => Promise<Trial>
  write: (tx: Tx, plan: { line: number; data: unknown }[]) => Promise<Made[]>
}

function jobOf<T>(trial: (client: Client) => Promise<Trial<T>>, write: (tx: Tx, plan: { line: number; data: T }[]) => Promise<Made[]>): Job {
  return { trial, write } as unknown as Job
}

function theJob(kind: ImportKind, parsed: ParsedCsv, schoolId: string, yearId: string, choices: Choices): Job {
  switch (kind) {
    case "classes":
      return jobOf((c) => trialClasses(c, parsed, yearId), (tx, plan) => writeClasses(tx, schoolId, plan))
    case "fees":
      return jobOf((c) => trialFees(c, parsed, yearId), (tx, plan) => writeFees(tx, schoolId, plan))
    case "staff":
      return jobOf((c) => trialStaff(c, parsed, choices), (tx, plan) => writeStaff(tx, schoolId, plan))
    case "students":
      return jobOf((c) => trialStudents(c, parsed, yearId, choices), (tx, plan) => writeStudents(tx, schoolId, yearId, plan))
    case "guardians":
      return jobOf((c) => trialGuardians(c, parsed, choices), writeGuardians)
  }
}

/** A trial without what would be written: the screen needs the answers only. */
function shown(trial: Trial) {
  const { plan: _plan, ...rest } = trial
  return rest
}

/** POST /api/v1/import/[kind] — trial run or import. */
export async function POST(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  return handle(async () => {
    const { kind } = await ctx.params
    if (!isImportKind(kind)) return fail("NOT_FOUND", "Unknown import kind", 404)
    const g = await guard(req, IMPORT_PERMISSIONS[kind])
    if (isGuardFailure(g)) return g.response
    if (!staffHasPermission(g.session.roles, IMPORT_PERMISSIONS[kind])) return fail("FORBIDDEN", "Insufficient permissions", 403)

    const body = bodySchema.parse(await req.json())
    if (!body.bytesBase64 && !body.text?.trim()) return fail("VALIDATION_ERROR", "Nothing was sent: choose a file or paste the cells", 422, { reason: "EMPTY_FILE" })
    if ((body.bytesBase64?.length ?? 0) > IMPORT_MAX_BYTES * 1.4 || (body.text?.length ?? 0) > IMPORT_MAX_BYTES) {
      return fail("VALIDATION_ERROR", "The file is bigger than 2 MB: split it", 422, { reason: "TOO_BIG" })
    }

    let parsed: ParsedCsv
    try {
      parsed = body.bytesBase64 ? readImportBytes(Buffer.from(body.bytesBase64, "base64")) : readImportText(body.text!)
    } catch (err) {
      if (err instanceof ImportTooBigError) {
        return fail("VALIDATION_ERROR", err.kind === "rows" ? `The file carries more than ${err.limit} rows: split it` : "The file is bigger than 2 MB: split it", 422, { reason: "TOO_BIG" })
      }
      if (err instanceof NotATextFileError) return fail("VALIDATION_ERROR", "This is not a CSV file: copy the cells and paste them", 422, { reason: "NOT_TEXT" })
      throw err
    }
    if (parsed.rows.length === 0) return fail("VALIDATION_ERROR", "The file carries no rows", 422, { reason: "EMPTY_FILE" })

    const school = await db.school.findFirst({ select: { id: true } })
    if (!school) return fail("INTERNAL", "School not configured", 500)
    const activeYear = await db.academicYear.findFirst({ where: { isActive: true }, select: { id: true, name: true, nameAr: true } })
    if (!activeYear && (kind === "classes" || kind === "fees" || kind === "students")) {
      return fail("VALIDATION_ERROR", "No active school year: make one under Academic years before importing", 422, { reason: "NO_ACTIVE_YEAR" })
    }

    const job = theJob(kind, parsed, school.id, activeYear?.id ?? "", body.choices ?? {})
    const trial = await job.trial(db)
    // Students with guardians need the guardians' permission as well,
    // whatever language the titles are in.
    if (kind === "students" && hasGuardianColumns(trial.columns) && !staffHasPermission(g.session.roles, IMPORT_PERMISSIONS.guardians)) {
      return fail("FORBIDDEN", "Importing guardians needs the permission to manage guardians", 403)
    }

    if (body.mode === "trial") {
      await logAudit({
        userId: g.session.sub,
        action: "IMPORT_TRIAL",
        entity: "ImportJob",
        entityId: null,
        meta: { kind, rows: parsed.rows.length, counts: trial.counts },
        ip: getClientIp(req),
      })
      return ok({ kind, schoolYear: activeYear, ...shown(trial) })
    }

    if (!body.expected) return fail("VALIDATION_ERROR", "The counts of the trial run are missing", 422)
    try {
      const done = await commitImport(db, { schoolId: school.id, kind, userId: g.session.sub, expected: body.expected, onlyGood: body.onlyGood, ...job })
      await logAudit({
        userId: g.session.sub,
        action: "IMPORT",
        entity: "ImportJob",
        entityId: null,
        meta: { kind, importNo: done.importNo, counts: done.counts },
        ip: getClientIp(req),
      })
      return ok(done, 201)
    } catch (err) {
      if (err instanceof ChangedError) return fail("CHANGED", "The result differs from the trial run: nothing was written", 409, shown(err.trial))
      if (err instanceof ImportRefused) {
        return err.code === "HAS_FAULTS"
          ? fail("HAS_FAULTS", "The file has faults: correct them, or choose to import only the good rows", 409, shown(err.trial))
          : fail("NOTHING_NEW", "The file holds nothing new: nothing was written", 409, shown(err.trial))
      }
      throw err
    }
  })
}

/** GET /api/v1/import/[kind] — the past imports, of the kinds this person may run. */
export async function GET(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  return handle(async () => {
    const { kind } = await ctx.params
    if (!isImportKind(kind)) return fail("NOT_FOUND", "Unknown import kind", 404)
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const mine = IMPORT_KINDS.filter((k) => staffHasPermission(g.session.roles, IMPORT_PERMISSIONS[k]))
    if (mine.length === 0) return fail("FORBIDDEN", "Insufficient permissions", 403)
    const jobs = await db.importJob.findMany({
      where: { kind: { in: mine } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, importNo: true, kind: true, counts: true, status: true, reason: true, createdAt: true },
    })
    return ok({ items: jobs })
  })
}

// T3: the import API — one route for every kind. The trial run writes
// nothing; the commit re-checks everything inside the transaction and
// answers 409 CHANGED when the counts differ. The content of the file is
// never stored and never logged: the log gets the kind, the counts and the
// import number.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { readImportBytes, readImportText, ParsedCsv, ImportTooBigError } from "@/lib/import/reader"
import { trialClasses, commitClasses, trialFees, commitFees, ChangedError, DuplicateImportError } from "@/lib/import/kinds"

const KINDS = ["classes", "fees", "staff", "students", "guardians"] as const
type Kind = (typeof KINDS)[number]

const PERMISSIONS: Record<Kind, string> = {
  classes: "classes:manage",
  fees: "finance:manage",
  staff: "staff:create",
  students: "students:create",
  guardians: "guardians:manage",
}

const bodySchema = z.object({
  // The file's bytes, base64 (the screen reads the file), OR pasted text.
  bytesBase64: z.string().optional(),
  text: z.string().optional(),
  mode: z.enum(["trial", "commit"]).default("trial"),
  expected: z.object({ new: z.number(), exists: z.number(), faults: z.number() }).optional(),
  onlyGood: z.boolean().default(false),
})

/** POST /api/v1/import/[kind] — trial run or commit. */
export async function POST(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  return handle(async () => {
    const { kind: kindRaw } = await ctx.params
    const kind = kindRaw as Kind
    if (!KINDS.includes(kind)) return fail("VALIDATION_ERROR", "Unknown import kind", 422)

    const g = await guard(req, PERMISSIONS[kind])
    if (isGuardFailure(g)) return g.response

    // T4 will add staff/students/guardians; T3 answers plainly for them.
    if (kind === "staff" || kind === "students" || kind === "guardians") {
      return fail("VALIDATION_ERROR", "This kind is not available yet", 422)
    }

    const body = bodySchema.parse(await req.json())
    if (!body.bytesBase64 && !body.text) return fail("VALIDATION_ERROR", "Nothing was sent — attach a file or paste the cells", 422)

    let parsed: ParsedCsv
    try {
      parsed = body.bytesBase64 ? readImportBytes(Buffer.from(body.bytesBase64, "base64")) : readImportText(body.text!)
    } catch (err) {
      if (err instanceof ImportTooBigError) {
        return fail("VALIDATION_ERROR", err.kind === "rows" ? `The file carries more than ${err.limit} rows — split it` : `The file is bigger than ${err.limit} bytes`, 422)
      }
      throw err
    }
    if (parsed.rows.length === 0) return fail("VALIDATION_ERROR", "The file carries no rows", 422)

    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)
    const activeYear = await db.academicYear.findFirst({ where: { isActive: true }, select: { id: true, name: true, nameAr: true } })
    if (!activeYear) {
      return fail("VALIDATION_ERROR", "No active school year — make one under Academic years before importing", 422)
    }

    if (body.mode === "trial") {
      const trial = kind === "classes" ? await trialClasses(db, parsed, activeYear.id) : await trialFees(db, parsed, activeYear.id)
      await logAudit({
        userId: g.session.sub,
        action: "IMPORT_TRIAL",
        entity: "ImportJob",
        entityId: null,
        meta: { kind, rows: parsed.rows.length, counts: trial.counts },
        ip: getClientIp(req),
      })
      return ok({
        kind,
        schoolYear: { id: activeYear.id, name: activeYear.name, nameAr: activeYear.nameAr },
        delimiter: parsed.delimiter,
        unknownColumns: trial.unknownColumns,
        preview: trial.preview,
        counts: trial.counts,
        rows: trial.rows,
      })
    }

    // Commit: the expected counts from the trial ride along; when they
    // differ now, 409 CHANGED with the new result and nothing written.
    if (!body.expected) return fail("VALIDATION_ERROR", "The expected counts from the trial run are missing", 422)
    let outcome
    try {
      outcome = kind === "classes" ? await commitClasses(db, school.id, parsed, activeYear.id, g.session.sub, body.expected, body.onlyGood) : await commitFees(db, school.id, parsed, activeYear.id, g.session.sub, body.expected)
    } catch (err) {
      if (err instanceof ChangedError) return fail("CHANGED", "The result differs from the trial run — nothing was written", 409)
      if (err instanceof DuplicateImportError) return fail("DUPLICATE", err.message, 409)
      throw err
    }
    if ("changed" in outcome) {
      return fail("CHANGED", "The result differs from the trial run — nothing was written", 409, {
        counts: outcome.changed.counts,
        rows: outcome.changed.rows,
      })
    }

    await logAudit({
      userId: g.session.sub,
      action: "IMPORT",
      entity: "ImportJob",
      entityId: null,
      meta: { kind, importNo: outcome.importNo, counts: outcome.counts },
      ip: getClientIp(req),
    })

    return ok({ importNo: outcome.importNo, counts: outcome.counts }, 201)
  })
}

/** GET /api/v1/import/[kind] — the list of past imports of every kind (the screen shows all). */
export async function GET(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  return handle(async () => {
    const { kind: kindRaw } = await ctx.params
    const kind = kindRaw as Kind
    if (!KINDS.includes(kind)) return fail("VALIDATION_ERROR", "Unknown import kind", 422)
    // Any of the five permissions lets the staff member READ the list:
    // try the kind's own permission first, then the other four.
    let g: Awaited<ReturnType<typeof guard>> = await guard(req, PERMISSIONS[kind])
    if (isGuardFailure(g)) {
      for (const k of KINDS) {
        if (k === kind) continue
        const alt = await guard(req, PERMISSIONS[k])
        if (!isGuardFailure(alt)) {
          g = alt
          break
        }
      }
      if (isGuardFailure(g)) return g.response
    }

    const jobs = await db.importJob.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, importNo: true, kind: true, counts: true, status: true, reason: true, createdAt: true },
    })
    return ok({ items: jobs })
  })
}


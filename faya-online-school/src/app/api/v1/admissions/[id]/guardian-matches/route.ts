import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"

import { findGuardianMatches } from "@/lib/admissions-guardian"

/**
 * GET /api/v1/admissions/[id]/guardian-matches — review finding R1.
 *
 * What staff see before enrolling: the application's parent details and every
 * guardian whose saved phone is the same number (digits only, leading 00 = +),
 * each with name, relationship, their children and whether they have a login.
 * Staff then choose "same person" or "new guardian" in the enroll dialog.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "admissions:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const application = await db.admissionApplication.findUnique({
      where: { id },
      select: { parentName: true, parentPhone: true, parentEmail: true },
    })
    if (!application) return fail("NOT_FOUND", "Application not found", 404)

    const matches = await findGuardianMatches(db, application.parentPhone)
    return ok({
      application,
      matches,
    })
  })
}

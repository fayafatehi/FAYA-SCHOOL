import { db } from "@/lib/prisma"
import { ok, fail, handle } from "@/lib/api"
import { getClientIp } from "@/lib/audit"
import { rateLimit } from "@/lib/rate-limit"

/**
 * GET /api/v1/admissions/lookup — PUBLIC, unauthenticated.
 *
 * Two uses from the public /apply page:
 *  1. No params  -> lists targetable grade levels for the application form.
 *  2. ?applicationNo=FAYA-ADM-0001&phone=... -> tracks one application's
 *     pipeline status. The phone must match the recorded parent phone
 *     (digits-only compare) so application numbers cannot be enumerated.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const ip = getClientIp(req)
    const rl = rateLimit(`admissions-lookup:${ip}`, 30, 60 * 60 * 1000)
    if (!rl.allowed) {
      return fail("RATE_LIMITED", `Too many lookups. Try again in ${rl.retryAfterSec} seconds.`, 429)
    }

    const url = new URL(req.url)
    const applicationNo = url.searchParams.get("applicationNo")?.trim().toUpperCase() ?? ""
    const phone = url.searchParams.get("phone")?.trim() ?? ""

    const gradeLevels = await db.gradeLevel.findMany({
      orderBy: { level: "asc" },
      select: { id: true, name: true, nameAr: true },
    })

    if (!applicationNo && !phone) {
      return ok({ gradeLevels, application: null })
    }

    if (!applicationNo || !phone) {
      return fail("VALIDATION_ERROR", "Both applicationNo and phone are required for tracking", 422)
    }

    const digits = (s: string) => s.replace(/\D+/g, "")
    const application = await db.admissionApplication.findUnique({
      where: { applicationNo },
      include: { targetGradeLevel: { select: { name: true, nameAr: true } } },
    })
    if (!application || digits(application.parentPhone) !== digits(phone)) {
      return fail("NOT_FOUND", "No application matches this number and phone", 404)
    }

    return ok({
      gradeLevels,
      application: {
        applicationNo: application.applicationNo,
        status: application.status,
        applicant: application.fullName,
        targetGrade: application.targetGradeLevel
          ? { name: application.targetGradeLevel.name, nameAr: application.targetGradeLevel.nameAr }
          : null,
        createdAt: application.createdAt,
        decidedAt: application.decidedAt,
      },
    })
  })
}

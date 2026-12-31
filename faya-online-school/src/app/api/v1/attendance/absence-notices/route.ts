// K4: "Try again" for the failed absence messages of one day.
//
// POST /api/v1/attendance/absence-notices — body { date } — re-sends the
// FAILED notices of that school day (attendance:mark) and answers with the
// same counts the attendance screen shows. PENDING rows are sent too, so a
// save whose sender crashed recovers here. NOT_CONNECTED stays
// NOT_CONNECTED until the school connects a provider.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { sendPendingAbsenceNotices, noticeOutcomeCounts } from "@/lib/absence-notices"

const retrySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })

/** POST /api/v1/attendance/absence-notices */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:mark")
    if (isGuardFailure(g)) return g.response

    const body = retrySchema.parse(await req.json())
    const date = new Date(`${body.date}T00:00:00`)
    const school = await db.school.findFirst({ select: { id: true } })
    if (!school) return ok({ told: 0, notReached: 0, failed: 0 })

    // PENDING + FAILED are sent again; NOT_CONNECTED is not (nothing would
    // change until a provider is connected).
    await db.absenceNotice.updateMany({
      where: { schoolId: school.id, date, status: "FAILED" },
      data: { status: "PENDING", error: null },
    })
    const summary = await sendPendingAbsenceNotices(school.id, date, new Date(), body.date)
    const counts = await noticeOutcomeCounts(school.id, date)
    return ok({ notices: { ...summary, ...counts } })
  })
}

/** GET /api/v1/attendance/absence-notices?date=YYYY-MM-DD — the counts for
 *  the attendance screen, without phone numbers. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:mark")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const dateParam = url.searchParams.get("date") ?? ""
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      const d = new Date()
      const counts = await noticeOutcomeCounts((await db.school.findFirst({ select: { id: true } }))?.id ?? "", new Date(`${d.toISOString().slice(0, 10)}T00:00:00`))
      return ok({ notices: counts })
    }
    const counts = await noticeOutcomeCounts((await db.school.findFirst({ select: { id: true } }))?.id ?? "", new Date(`${dateParam}T00:00:00`))
    return ok({ notices: counts })
  })
}

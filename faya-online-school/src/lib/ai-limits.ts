// K6 (plan v3 part B): daily usage limits for the AI study helper — per
// student and per school, counted on the audit rows themselves (one row per
// successful assistant turn). In-memory per-minute limits still apply on
// top; these are the durable daily ones.
//
// L3.2: the counts key on the STUDENT id (every assistant audit row stores
// the student's id in entityId), the pronunciation attempts COUNT toward
// the student's limit, and the day is the SCHOOL'S day — midnight is taken
// in School.timezone, never in the server's zone.
import { db } from "@/lib/prisma"

export const DAILY_STUDENT_LIMIT = 40
export const DAILY_SCHOOL_LIMIT = 600

/** The actions that consume the daily allowance (entity "AssistantChat"
 *  rows carry the student id in entityId; pronunciation attempts join them
 *  with the same convention — see the attempt route). */
export const DAILY_COUNTED_ACTIONS = ["ASSISTANT_CHAT", "ASSISTANT_CHAT_VOICE", "PRONUNCIATION_ATTEMPT"]
const DAILY_COUNTED_ENTITIES = ["AssistantChat", "PronunciationAttempt"]

/** The UTC instant of local midnight for the day `now` falls on, in the
 *  given time zone ("2026-12-31" in Asia/Aden begins at 2026-12-30T21:00Z). */
export function schoolDayStart(now: Date, timezone: string): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
  const naive = new Date(`${day}T00:00:00Z`)
  // The zone's offset EAST of UTC at that instant, from the formatted
  // wall-clock: wall = instant + offset, so instant = naive - offset.
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(naive)
  const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT+00:00"
  const m = name.match(/GMT([+-])(\d{2}):(\d{2})/)
  if (!m) return naive
  const sign = m[1] === "-" ? -1 : 1
  const offsetMin = sign * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10))
  return new Date(naive.getTime() - offsetMin * 60_000)
}

export async function dailyUsage(studentId: string): Promise<{ student: number; school: number }> {
  const school = await db.school.findFirst({ select: { timezone: true } })
  const dayStart = schoolDayStart(new Date(), school?.timezone ?? "Asia/Aden")
  const [student, schoolCount] = await Promise.all([
    db.auditLog.count({ where: { action: { in: DAILY_COUNTED_ACTIONS }, entity: { in: DAILY_COUNTED_ENTITIES }, entityId: studentId, createdAt: { gte: dayStart } } }),
    db.auditLog.count({ where: { action: { in: DAILY_COUNTED_ACTIONS }, entity: { in: DAILY_COUNTED_ENTITIES }, createdAt: { gte: dayStart } } }),
  ])
  return { student, school: schoolCount }
}

export async function dailyLimitsReached(studentId: string): Promise<{ reached: boolean; which: "STUDENT" | "SCHOOL" | null }> {
  const usage = await dailyUsage(studentId)
  if (usage.student >= DAILY_STUDENT_LIMIT) return { reached: true, which: "STUDENT" }
  if (usage.school >= DAILY_SCHOOL_LIMIT) return { reached: true, which: "SCHOOL" }
  return { reached: false, which: null }
}

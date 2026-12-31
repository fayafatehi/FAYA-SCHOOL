// K6 (plan v3 part B): daily usage limits for the AI study helper — per
// student and per school, counted on the audit rows themselves (one row per
// successful assistant turn). In-memory per-minute limits still apply on
// top; these are the durable daily ones.
import { db } from "@/lib/prisma"

export const DAILY_STUDENT_LIMIT = 40
export const DAILY_SCHOOL_LIMIT = 600

export async function dailyUsage(studentId: string): Promise<{ student: number; school: number }> {
  const dayStart = new Date()
  dayStart.setHours(0, 0, 0, 0)
  const [student, school] = await Promise.all([
    db.auditLog.count({ where: { action: { in: ["ASSISTANT_CHAT", "ASSISTANT_CHAT_VOICE"] }, entity: "AssistantChat", entityId: studentId, createdAt: { gte: dayStart } } }),
    db.auditLog.count({ where: { action: { in: ["ASSISTANT_CHAT", "ASSISTANT_CHAT_VOICE"] }, entity: "AssistantChat", createdAt: { gte: dayStart } } }),
  ])
  return { student, school }
}

export async function dailyLimitsReached(studentId: string): Promise<{ reached: boolean; which: "STUDENT" | "SCHOOL" | null }> {
  const usage = await dailyUsage(studentId)
  if (usage.student >= DAILY_STUDENT_LIMIT) return { reached: true, which: "STUDENT" }
  if (usage.school >= DAILY_SCHOOL_LIMIT) return { reached: true, which: "SCHOOL" }
  return { reached: false, which: null }
}

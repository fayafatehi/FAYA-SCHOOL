import { db } from "@/lib/prisma"

/** Log rows about reported concerns. A row says WHO reported or opened a report,
 *  so showing it tells other people that a child asked for help. The rows are
 *  kept in the database, and no general list may show them: spread
 *  `where: GENERAL_LOG` into every query that lists the log. */
export const CONCERN_LOG_ENTITIES = ["ConcernReport", "ConcernNote"]
export const GENERAL_LOG = { entity: { notIn: CONCERN_LOG_ENTITIES } }

interface AuditInput {
  userId?: string | null
  action: string
  entity: string
  entityId?: string | null
  meta?: Record<string, unknown> | null
  ip?: string | null
  userAgent?: string | null
}

export function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")
  if (fwd) return fwd.split(",")[0].trim()
  return req.headers.get("x-real-ip") ?? "127.0.0.1"
}

export async function logAudit(input: AuditInput): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        userId: input.userId ?? null,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId ?? null,
        meta: input.meta ? JSON.stringify(input.meta) : null,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
      },
    })
  } catch (e) {
    // Auditing must never break the main flow; surface in server logs.
    console.error("[audit] failed to write entry:", e)
  }
}

// K6 (plan v3 part B): the AI study helper's school-level settings. The
// helper is OFF at first: the school turns it on only when a written
// agreement with the AI company exists (with the date), and every child
// also needs the K2 "AI_HELPER" consent — without both, no request leaves
// the server.
import type { PrismaClient } from "@prisma/client"

export const K6_SETTINGS = {
  /** "1" after the school confirms a written agreement exists. */
  enabled: "ai.enabled",
  /** Free-text/markdown note; the date is part of the saved note. */
  agreementNote: "ai.agreementNote",
  /** The agreement date the school entered. */
  agreementDate: "ai.agreementDate",
} as const

export async function aiHelperSettings(db: PrismaClient): Promise<{
  enabled: boolean
  agreementNote: string
  agreementDate: string
}> {
  const rows = await db.setting.findMany({ where: { key: { in: [K6_SETTINGS.enabled, K6_SETTINGS.agreementNote, K6_SETTINGS.agreementDate] } } })
  const value = (key: string) => rows.find((r) => r.key === key)?.value ?? ""
  return {
    enabled: value(K6_SETTINGS.enabled) === "1",
    agreementNote: value(K6_SETTINGS.agreementNote),
    agreementDate: value(K6_SETTINGS.agreementDate),
  }
}

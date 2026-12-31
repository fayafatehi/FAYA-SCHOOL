// K4 (plan v3): the absence-message settings rows. The Setting.key constants
// live here so every reader and the Settings page use the same rows.
import type { PrismaClient } from "@prisma/client"
export const K4_SETTINGS = {
  /** The whole feature: "1" (default) sends absence messages. */
  enabled: "absence.enabled",
  /** The WhatsApp channel: "0" (default) — in-app only until the school
   *  turns it on (and connects a real provider). */
  whatsapp: "absence.whatsapp",
  /** The message template the school can change. */
  titleEn: "absence.titleEn",
  titleAr: "absence.titleAr",
  bodyEn: "absence.bodyEn",
  bodyAr: "absence.bodyAr",
} as const

/** Reads all four template rows and the two switches for the Settings page
 *  and the API answer. */
export async function absenceSettings(db: PrismaClient): Promise<{
  enabled: boolean
  whatsapp: boolean
  titleEn: string
  titleAr: string
  bodyEn: string
  bodyAr: string
}> {
  const rows: { key: string; value: string }[] = await db.setting.findMany({ where: { key: { in: [K4_SETTINGS.enabled, K4_SETTINGS.whatsapp, K4_SETTINGS.titleEn, K4_SETTINGS.titleAr, K4_SETTINGS.bodyEn, K4_SETTINGS.bodyAr] } } })
  const value = (key: string) => rows.find((r) => r.key === key)?.value ?? ""
  return {
    enabled: value(K4_SETTINGS.enabled) !== "0",
    whatsapp: value(K4_SETTINGS.whatsapp) === "1",
    titleEn: value(K4_SETTINGS.titleEn),
    titleAr: value(K4_SETTINGS.titleAr),
    bodyEn: value(K4_SETTINGS.bodyEn),
    bodyAr: value(K4_SETTINGS.bodyAr),
  }
}

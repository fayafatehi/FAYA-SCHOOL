// K1 (plan v3): the school-level welfare settings that live in Setting rows.
// The Setting.key constants live here so every reader uses the same row.
import type { PrismaClient } from "@prisma/client"

export const K1_SETTINGS = {
  /** The welfare work phone shown on the report form and the Safety page. */
  workPhone: "welfare.workPhone",
} as const

/** Reads the welfare work phone, trimmed; empty string means not entered. */
export async function welfareSetting(db: PrismaClient): Promise<string> {
  const row = await db.setting.findUnique({ where: { key: K1_SETTINGS.workPhone } })
  return row?.value?.trim() ?? ""
}

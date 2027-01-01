// Who may be handed a child, and who may allow it by phone. One place for the
// rules that the pickup list, the driver's manifest and the handover share.
//
// A guardian who is blocked for a child must not come back by another way: as
// a pickup person the school added BEFORE the block, as a name typed for a
// phone authorization, or as a new pickup person. So the block is checked
// again every time, by name and by phone number.
import { db } from "@/lib/prisma"
import { normalizeForSafety } from "@/lib/student-safety"
import { staffHasPermission } from "@/lib/student-access"
import { ROLES } from "@/lib/rbac"

export interface BlockedGuardian {
  fullName: string
  fullNameAr: string | null
  phone: string | null
}

export async function blockedGuardiansOf(studentId: string): Promise<BlockedGuardian[]> {
  const links = await db.studentGuardian.findMany({
    where: { studentId, accessBlocked: true },
    select: { guardian: { select: { fullName: true, fullNameAr: true, phone: true } } },
  })
  return links.map((l) => l.guardian)
}

const TITLES = new Set(["mr", "mrs", "ms", "dr", "eng", "haj", "haji", "السيد", "السيده", "استاذ", "الاستاذ", "دكتور", "الدكتور", "مهندس", "المهندس", "حاج", "الحاج"])

/** The words of a name in one form: no titles, "Al-Sabri" = "Al Sabri" =
 *  "Alsabri", "عبد الله" = "عبدالله". */
function nameWords(name: string): string[] {
  const words = normalizeForSafety(name)
    .replace(/[.,،_]/g, " ")
    .replace(/(^|\s)(al|el|عبد|ابو|بن|ال)[\s-]+(?=\S)/g, "$1$2")
    .replace(/-/g, " ")
    .split(/\s+/)
    .filter(Boolean)
  while (words.length > 1 && TITLES.has(words[0])) words.shift()
  return words
}

/** True when all words of `short` appear in `long`, in the same order. */
function inOrder(short: string[], long: string[]): boolean {
  let i = 0
  for (const w of long) if (w === short[i]) i += 1
  return i === short.length
}

/** True when two names can be the same person: the same first name, and one
 *  name holds all words of the other ("Khalid Mohammed" and "Khalid Mohammed
 *  Ali"). A name of one word is enough only when it is the shorter, given one.
 *  "Omar Khalid Mohammed" is somebody else: a son carries his father's name. */
function sameName(given: string, blocked: string): boolean {
  const g = nameWords(given)
  const b = nameWords(blocked)
  if (g.length === 0 || b.length === 0) return false
  if (g.join("") === b.join("")) return true
  // A part of the blocked name, the family name alone for example.
  const part = g.join(" ")
  if (part.length >= 5 && b.join(" ").includes(part)) return true
  if (g[0] !== b[0]) return false
  return inOrder(g, b) || (b.length >= 2 && inOrder(b, g))
}

/** The last seven digits: the same number with and without the country code. */
function phoneTail(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "")
  return digits.length >= 7 ? digits.slice(-7) : null
}

/** True when this person can be one of the blocked guardians. */
export function matchesBlockedGuardian(blocked: BlockedGuardian[], person: { name: string; phone?: string | null }): boolean {
  const tail = phoneTail(person.phone)
  return blocked.some(
    (g) => sameName(person.name, g.fullName) || (g.fullNameAr ? sameName(person.name, g.fullNameAr) : false) || (tail !== null && tail === phoneTail(g.phone)),
  )
}

/** Who may allow a handover by phone: the principal, and every school role that
 *  holds guardians:manage. Read from the role table, never a list by hand. The
 *  platform account (SUPER_ADMIN holds everything) is nobody a driver calls. */
export function mayAllowByPhone(roles: string[]): boolean {
  return roles.includes("PRINCIPAL") || staffHasPermission(roles.filter((r) => r !== "SUPER_ADMIN"), "guardians:manage")
}

export const PHONE_ROLES: string[] = ROLES.map((r) => r.key).filter((key) => mayAllowByPhone([key]))

/** The open accounts that may allow a handover by phone, for the driver. */
export async function phoneStaff(): Promise<{ id: string; fullName: string; fullNameAr: string | null }[]> {
  return db.user.findMany({
    where: { isActive: true, roles: { some: { role: { key: { in: PHONE_ROLES } } } } },
    select: { id: true, fullName: true, fullNameAr: true },
    orderBy: { fullName: "asc" },
  })
}

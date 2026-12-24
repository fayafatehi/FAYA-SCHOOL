// Guardian matching for admissions (review finding R1).
//
// Staff decide who becomes a child's guardian; nothing is linked
// automatically. Guardians whose saved phone is the same number as the
// application's parent phone (digits only, a leading 00 counts like +) are
// shown to staff before enrolling, with their children and whether they have
// a login.

import type { PrismaClient } from "@prisma/client"

import { phonesMatch } from "@/lib/phone"

/** What staff see for each guardian that matches the application's phone. */
export interface GuardianMatch {
  id: string
  fullName: string
  fullNameAr: string | null
  relationship: string
  phone: string
  email: string | null
  hasLogin: boolean
  children: { id: string; studentNo: string; fullName: string; fullNameAr: string | null }[]
}

type GuardianQueries = Pick<PrismaClient, "guardian">

/** Every guardian whose saved phone is the same number, with their children. */
export async function findGuardianMatches(tx: GuardianQueries, phone: string | null): Promise<GuardianMatch[]> {
  if (!phone) return []
  const guardians = await tx.guardian.findMany({
    select: {
      id: true,
      fullName: true,
      fullNameAr: true,
      relationship: true,
      phone: true,
      email: true,
      userId: true,
      students: {
        select: { student: { select: { id: true, studentNo: true, fullName: true, fullNameAr: true } } },
      },
    },
  })
  // Phones are compared in JavaScript by digits only — no SQL dialect
  // differences, and saved numbers stay exactly as they are.
  return guardians
    .filter((gd) => phonesMatch(gd.phone, phone))
    .map((gd) => ({
      id: gd.id,
      fullName: gd.fullName,
      fullNameAr: gd.fullNameAr,
      relationship: gd.relationship,
      phone: gd.phone,
      email: gd.email,
      hasLogin: gd.userId != null,
      children: gd.students.map((sg) => sg.student),
    }))
}

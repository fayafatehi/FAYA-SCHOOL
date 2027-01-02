// First-run setup: one school, the built-in roles, the grade levels and one
// administrator. It works once, on a database with no user and no school, and
// only for someone who knows the SETUP_KEY of the server.
//
// Review finding R6: the old version issued about 260 queries inside one
// transaction (an upsert per permission, a lookup and a create per role,
// a create per grade level), which failed on a slow database link. The
// missing permissions, roles, role permissions and grade levels are now
// written with createMany around a handful of reads — about ten commands in
// the transaction — and the transaction gets a 30 s timeout with a 10 s
// maxWait. The result is the same roles and permissions, still once only,
// with nothing changed when a run fails.
import { searchNameOnly } from "@/lib/name-search"
import { createHash, timingSafeEqual } from "node:crypto"
import type { Prisma } from "@prisma/client"
import { z } from "zod"

import { hashPassword, newPasswordSchema } from "@/lib/auth/password"
import { publicDemoProblem } from "@/lib/demo"
import { PERMISSIONS, ROLES, ROLE_PERMISSIONS } from "@/lib/rbac"

type Client = Pick<Prisma.TransactionClient, "user" | "school" | "role" | "permission" | "rolePermission" | "gradeLevel">
type Connection = Client & {
  $transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, options?: { maxWait?: number; timeout?: number }): Promise<T>
}

const MIN_KEY_LENGTH = 16
/** One fixed value: the column is unique, so two setups at once cannot both succeed. */
const SCHOOL_CODE = "MAIN"
/** R6: slow database links need more than the defaults (2 s / 5 s). */
const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 }

export const setupSchema = z
  .object({
    setupKey: z.string().min(1).max(200),
    schoolName: z.string().trim().min(2).max(120),
    schoolNameAr: z.string().trim().min(2).max(120),
    firstGrade: z.number().int().min(1).max(12),
    lastGrade: z.number().int().min(1).max(12),
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().email().max(200),
    password: newPasswordSchema,
    locale: z.enum(["en", "ar"]).default("en"),
  })
  .refine((v) => v.firstGrade <= v.lastGrade, { path: ["lastGrade"], message: "The last grade comes before the first" })

export type SetupInput = z.infer<typeof setupSchema>

export type SetupState = "READY" | "NO_KEY" | "DONE"

async function isEmpty(db: Client): Promise<boolean> {
  return (await db.user.count()) === 0 && (await db.school.count()) === 0
}

export async function setupState(db: Client): Promise<SetupState> {
  if (!(await isEmpty(db))) return "DONE"
  return (process.env.SETUP_KEY ?? "").length >= MIN_KEY_LENGTH ? "READY" : "NO_KEY"
}

export function setupKeyMatches(given: string): boolean {
  const key = process.env.SETUP_KEY ?? ""
  if (key.length < MIN_KEY_LENGTH) return false
  const digest = (v: string) => createHash("sha256").update(v).digest()
  return timingSafeEqual(digest(given), digest(key))
}

/** Creates the permissions and built-in roles that are missing. Returns role ids by key. */
export async function createRoles(db: Client): Promise<Record<string, string>> {
  // Permissions: read once, create the missing ones in one command, read again.
  const knownPermissions = new Map(
    (await db.permission.findMany({ select: { key: true, id: true } })).map((p) => [p.key, p.id])
  )
  const missingPermissions = PERMISSIONS.filter((p) => !knownPermissions.has(p.key))
  if (missingPermissions.length > 0) {
    await db.permission.createMany({
      data: missingPermissions.map(({ key, name, nameAr, category }) => ({ key, name, nameAr, category })),
    })
  }
  const permissionIds = new Map(
    (await db.permission.findMany({ select: { key: true, id: true } })).map((p) => [p.key, p.id])
  )

  // Roles: read once, create the missing ones in one command, read again.
  const knownRoles = new Map((await db.role.findMany({ select: { key: true, id: true } })).map((r) => [r.key, r.id]))
  const missingRoles = ROLES.filter((role) => !knownRoles.has(role.key))
  if (missingRoles.length > 0) {
    await db.role.createMany({
      data: missingRoles.map((role) => ({ ...role, isSystem: true })),
    })
  }
  const roleIds: Record<string, string> = {}
  for (const r of await db.role.findMany({ select: { key: true, id: true } })) {
    roleIds[r.key] = r.id
  }

  // Role permissions only for the roles this run created (existing roles keep
  // what they have) — one command for all of them.
  const pairs = missingRoles.flatMap((role) => {
    const roleId = roleIds[role.key]
    const keys = ROLE_PERMISSIONS[role.key]
    if (!roleId || !Array.isArray(keys)) return []
    return keys.flatMap((key) => {
      const permissionId = permissionIds.get(key)
      return permissionId ? [{ roleId, permissionId }] : []
    })
  })
  if (pairs.length > 0) await db.rolePermission.createMany({ data: pairs })

  return roleIds
}

export async function createGradeLevels(db: Client, schoolId: string, first: number, last: number) {
  const rows: { schoolId: string; level: number; name: string; nameAr: string; stage: string }[] = []
  for (let level = first; level <= last; level++) {
    rows.push({
      schoolId,
      level,
      name: `Grade ${level}`,
      nameAr: `الصف ${level}`,
      stage: level <= 6 ? "PRIMARY" : level <= 9 ? "MIDDLE" : "SECONDARY",
    })
  }
  if (rows.length > 0) await db.gradeLevel.createMany({ data: rows })
  return db.gradeLevel.findMany({
    where: { schoolId, level: { gte: first, lte: last } },
    orderBy: { level: "asc" },
    select: { id: true, level: true },
  })
}

/** Runs the setup. Returns null, and changes nothing, when it was already done. */
export async function runSetup(db: Connection, input: SetupInput): Promise<{ schoolId: string; userId: string } | null> {
  const passwordHash = await hashPassword(input.password)
  try {
    return await db.$transaction(async (tx) => {
      if (!(await isEmpty(tx))) return null
      const school = await tx.school.create({
        data: { name: input.schoolName, nameAr: input.schoolNameAr, code: SCHOOL_CODE, defaultLocale: input.locale },
      })
      const roleIds = await createRoles(tx)
      await createGradeLevels(tx, school.id, input.firstGrade, input.lastGrade)
      const user = await tx.user.create({
        data: { email: input.email, ...searchNameOnly({ fullName: input.fullName }), passwordHash, locale: input.locale, roles: { create: { roleId: roleIds.SUPER_ADMIN } } },
      })
      return { schoolId: school.id, userId: user.id }
    }, TX_OPTIONS)
  } catch (e) {
    // Another setup finished first.
    if ((e as { code?: string }).code === "P2002") return null
    throw e
  }
}

/** Why the demo data may not be added to this database, or null when it may. */
export async function seedProblem(db: Client): Promise<string | null> {
  if (process.env.NODE_ENV === "production") {
    const problem = publicDemoProblem()
    if (problem) return problem
  }
  if (!(await isEmpty(db))) {
    return "This database already has a school or users, so nothing was changed. Point DATABASE_URL at a new empty database to get the demo data."
  }
  return null
}

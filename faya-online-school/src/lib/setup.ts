// First-run setup: one school, the built-in roles, the grade levels and one
// administrator. It works once, on a database with no user and no school, and
// only for someone who knows the SETUP_KEY of the server.
import { createHash, timingSafeEqual } from "node:crypto"
import type { Prisma } from "@prisma/client"
import { z } from "zod"

import { hashPassword } from "@/lib/auth/password"
import { PERMISSIONS, ROLES, ROLE_PERMISSIONS } from "@/lib/rbac"

type Client = Pick<Prisma.TransactionClient, "user" | "school" | "role" | "permission" | "rolePermission" | "gradeLevel">
type Connection = Client & { $transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> }

const MIN_KEY_LENGTH = 16
/** One fixed value: the column is unique, so two setups at once cannot both succeed. */
const SCHOOL_CODE = "MAIN"

/** The password rule for logins that people choose themselves. */
export const newPasswordSchema = z
  .string()
  .min(10)
  .max(72)
  .refine((v) => /\p{L}/u.test(v) && /\d/.test(v), { message: "Use at least one letter and one digit" })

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
  const permissionIds: Record<string, string> = {}
  for (const { key, name, nameAr, category } of PERMISSIONS) {
    permissionIds[key] = (await db.permission.upsert({ where: { key }, update: {}, create: { key, name, nameAr, category } })).id
  }
  const roleIds: Record<string, string> = {}
  for (const role of ROLES) {
    const existing = await db.role.findUnique({ where: { key: role.key } })
    if (existing) {
      roleIds[role.key] = existing.id
      continue
    }
    const created = await db.role.create({ data: { ...role, isSystem: true } })
    roleIds[role.key] = created.id
    const keys = ROLE_PERMISSIONS[role.key]
    if (Array.isArray(keys)) {
      await db.rolePermission.createMany({ data: keys.map((key) => ({ roleId: created.id, permissionId: permissionIds[key] })) })
    }
  }
  return roleIds
}

export async function createGradeLevels(db: Client, schoolId: string, first: number, last: number) {
  const created: { id: string; level: number }[] = []
  for (let level = first; level <= last; level++) {
    created.push(
      await db.gradeLevel.create({
        data: { schoolId, level, name: `Grade ${level}`, nameAr: `الصف ${level}`, stage: level <= 6 ? "PRIMARY" : level <= 9 ? "MIDDLE" : "SECONDARY" },
      })
    )
  }
  return created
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
        data: { email: input.email, fullName: input.fullName, passwordHash, locale: input.locale, roles: { create: { roleId: roleIds.SUPER_ADMIN } } },
      })
      return { schoolId: school.id, userId: user.id }
    })
  } catch (e) {
    // Another setup finished first.
    if ((e as { code?: string }).code === "P2002") return null
    throw e
  }
}

/** Why the demo data may not be added to this database, or null when it may. */
export async function seedProblem(db: Client): Promise<string | null> {
  if (process.env.NODE_ENV === "production") {
    return "The demo data is not for production, so nothing was changed. Open /setup to start a real school."
  }
  if (!(await isEmpty(db))) {
    return "This database already has a school or users, so nothing was changed. Point DATABASE_URL at a new empty database to get the demo data."
  }
  return null
}

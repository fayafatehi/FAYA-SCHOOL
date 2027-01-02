import { z } from "zod"

import { db } from "@/lib/prisma"
import { searchNameFilter, searchNameOnly } from "@/lib/name-search"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hashPassword, newPasswordSchema } from "@/lib/auth/password"
import { ROLE_PERMISSIONS } from "@/lib/rbac"
import { roleChangeProblem } from "@/lib/role-rules"

const createSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  // U1: a password staff set follows the same rule as one a person chooses.
  password: newPasswordSchema,
  fullName: z.string().trim().min(2).max(120),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  locale: z.enum(["en", "ar"]).default("en"),
  roleKeys: z.array(z.string()).min(1),
})

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "users:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url)

    const where = {
      OR: p.search
        ? [
            { email: { contains: p.search } },
            { fullName: { contains: p.search } },
            { fullNameAr: { contains: p.search } },
            ...(searchNameFilter(p.search) ? [searchNameFilter(p.search)!] : []),
          ]
        : undefined,
    }

    const [total, rows] = await Promise.all([
      db.user.count({ where }),
      db.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: p.skip,
        take: p.take,
        select: {
          id: true,
          email: true,
          fullName: true,
          fullNameAr: true,
          locale: true,
          isActive: true,
          mfaEnabled: true,
          lastLoginAt: true,
          createdAt: true,
          roles: { include: { role: { select: { key: true, name: true, nameAr: true } } } },
        },
      }),
    ])

    return ok({
      meta: listMeta(total, p),
      items: rows.map((u) => ({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        fullNameAr: u.fullNameAr,
        locale: u.locale,
        isActive: u.isActive,
        mfaEnabled: u.mfaEnabled,
        lastLoginAt: u.lastLoginAt,
        roles: u.roles.map((r) => ({ key: r.role.key, name: r.role.name, nameAr: r.role.nameAr })),
      })),
    })
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "users:create")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())

    const validRoles = body.roleKeys.filter((k) => k in ROLE_PERMISSIONS)
    // U5 point 8: a role that is not in the database answers 422 WITH ITS
    // NAME and nothing is saved (the old code answered 201 with a person
    // without any role when the filter dropped everything).
    const unknown = body.roleKeys.filter((k) => !ROLE_PERMISSIONS[k])
    if (unknown.length > 0) return fail("VALIDATION_ERROR", `Unknown role: ${unknown.join(", ")}`, 422, { roles: unknown })
    if (validRoles.length === 0) return fail("VALIDATION_ERROR", "At least one role is required", 422)
    const problem = roleChangeProblem(g.session, null, [], validRoles)
    if (problem) return fail("FORBIDDEN", problem, 403)

    const roleRecords = await db.role.findMany({ where: { key: { in: validRoles } } })
    const foundKeys = roleRecords.map((r) => r.key)
    const missing = validRoles.filter((k) => !foundKeys.includes(k))
    if (missing.length > 0) {
      return fail("VALIDATION_ERROR", `Unknown role: ${missing.join(", ")}`, 422, { roles: missing })
    }

    const user = await db.user.create({
      data: {
        email: body.email,
        passwordHash: await hashPassword(body.password),
        ...searchNameOnly({ fullName: body.fullName, fullNameAr: body.fullNameAr || null }),
        locale: body.locale,
        roles: { create: roleRecords.map((r) => ({ roleId: r.id })) },
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "User",
      entityId: user.id,
      meta: { email: body.email, roles: validRoles },
      ip: getClientIp(req),
    })

    return ok({ id: user.id }, 201)
  })
}

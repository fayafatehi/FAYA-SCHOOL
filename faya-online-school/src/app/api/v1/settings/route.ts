import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { K1_SETTINGS, welfareSetting } from "@/lib/concern-settings"

/** GET /api/v1/settings */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:read")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const [activeYear, activeTerm, workPhone] = await Promise.all([
      db.academicYear.findFirst({ where: { isActive: true } }),
      db.term.findFirst({ where: { isActive: true } }),
      welfareSetting(db),
    ])

    // The candidate officers, for the naming selects: active accounts that
    // hold the WELFARE_OFFICER role.
    const candidates = await db.userRole.findMany({
      where: { role: { key: "WELFARE_OFFICER" }, user: { isActive: true } },
      select: { user: { select: { id: true, fullName: true, email: true } } },
      orderBy: { user: { fullName: "asc" } },
    })

    return ok({
      school,
      activeYear,
      activeTerm,
      welfare: {
        officerUserId: school.welfareOfficerUserId,
        backupUserId: school.welfareBackupUserId,
        workPhone: workPhone ?? "",
        candidates: candidates.map((c) => ({ id: c.user.id, fullName: c.user.fullName, email: c.user.email })),
        // L1.4: the page shows a warning when a named person's account is
        // closed or no longer holds WELFARE_OFFICER.
        officerValid: school.welfareOfficerUserId ? candidates.some((c) => c.user.id === school.welfareOfficerUserId) : true,
        backupValid: school.welfareBackupUserId ? candidates.some((c) => c.user.id === school.welfareBackupUserId) : true,
      },
    })
  })
}

const updateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  nameAr: z.string().trim().min(2).max(120).optional(),
  timezone: z.string().trim().max(50).optional(),
  defaultLocale: z.enum(["en", "ar"]).optional(),
  address: z.string().trim().max(200).optional().or(z.literal("")),
  addressAr: z.string().trim().max(200).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  email: z.string().trim().email().optional().or(z.literal("")),
  // K1: naming the welfare officer and the backup, and the work phone shown
  // on the report form and the Safety page. Empty string clears.
  welfareOfficerUserId: z.string().trim().max(64).optional().or(z.literal("")),
  welfareBackupUserId: z.string().trim().max(64).optional().or(z.literal("")),
  welfareWorkPhone: z.string().trim().max(40).optional().or(z.literal("")),
})

/** One active user holding the WELFARE_OFFICER role, or null. */
async function activeWelfareOfficer(userId: string): Promise<{ id: string } | null> {
  const row = await db.userRole.findFirst({
    where: { userId, role: { key: "WELFARE_OFFICER" }, user: { isActive: true } },
    select: { userId: true },
  })
  return row ? { id: row.userId } : null
}

export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:manage")
    if (isGuardFailure(g)) return g.response

    const body = updateSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const data: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(body)) {
      if (k === "welfareOfficerUserId" || k === "welfareBackupUserId" || k === "welfareWorkPhone") continue
      if (v !== undefined) data[k] = v === "" ? null : v
    }

    // L1.4: the named people are validated only when THIS request changes
    // them — a closed account elsewhere must never block saving the school's
    // phone number. The same-person rule still holds whenever both are set.
    const officerId = body.welfareOfficerUserId === undefined ? school.welfareOfficerUserId : body.welfareOfficerUserId || null
    const backupId = body.welfareBackupUserId === undefined ? school.welfareBackupUserId : body.welfareBackupUserId || null
    if (officerId && backupId && officerId === backupId) {
      return fail("VALIDATION_ERROR", "The welfare officer and the backup cannot be the same person", 422)
    }
    if (body.welfareOfficerUserId !== undefined || body.welfareBackupUserId !== undefined) {
      for (const [label, id] of [["welfare officer", officerId], ["backup welfare officer", backupId]] as const) {
        if (id && !(await activeWelfareOfficer(id))) {
          return fail("VALIDATION_ERROR", `The ${label} must hold the welfare officer role on an open account`, 422)
        }
      }
    }
    if (body.welfareOfficerUserId !== undefined) data.welfareOfficerUserId = officerId
    if (body.welfareBackupUserId !== undefined) data.welfareBackupUserId = backupId

    const updated = await db.$transaction(async (tx) => {
      const saved = await tx.school.update({ where: { id: school.id }, data })
      if (body.welfareWorkPhone !== undefined) {
        await tx.setting.upsert({
          where: { key: K1_SETTINGS.workPhone },
          update: { value: body.welfareWorkPhone },
          create: { key: K1_SETTINGS.workPhone, value: body.welfareWorkPhone },
        })
      }
      return saved
    })

    const changedOfficer = data.welfareOfficerUserId !== undefined && school.welfareOfficerUserId !== updated.welfareOfficerUserId
    const changedBackup = data.welfareBackupUserId !== undefined && school.welfareBackupUserId !== updated.welfareBackupUserId
    if (changedOfficer || changedBackup) {
      // Tell the old and the new officer and the principal. Generic words —
      // nothing about any concern.
      const recipients = new Set<string>()
      for (const id of [school.welfareOfficerUserId, school.welfareBackupUserId, updated.welfareOfficerUserId, updated.welfareBackupUserId]) {
        if (id) recipients.add(id)
      }
      for (const id of await db.userRole.findMany({ where: { role: { key: "PRINCIPAL" }, user: { isActive: true } }, select: { userId: true } })) {
        recipients.add(id.userId)
      }
      const schoolName = updated.name
      await db.notification.createMany({
        data: [...recipients].map((userId) => ({
          userId,
          title: "Welfare officer assignment changed",
          titleAr: "تم تغيير تعيين مسؤول رعاية الطلاب",
          body: `${schoolName} changed who reads reported concerns. See the Settings page.`,
          bodyAr: "غيّرت المدرسة من يقرأ البلاغات. راجع صفحة الإعدادات.",
          type: "INFO",
          link: "/admin/settings",
        })),
      })
    }

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "School",
      entityId: school.id,
      meta: { fields: Object.keys(data) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}


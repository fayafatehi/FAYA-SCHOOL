import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { K1_SETTINGS, welfareSetting } from "@/lib/concern-settings"
import { K4_SETTINGS, absenceSettings } from "@/lib/absence-settings"
import { K6_SETTINGS, aiHelperSettings } from "@/lib/ai-settings"
import { mfaRequiredRoles } from "@/lib/auth/mfa-gate"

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
      mfaRequiredRoles: await mfaRequiredRoles(db),
      school,
      activeYear,
      activeTerm,
      absence: await absenceSettings(db),
      aiHelper: await aiHelperSettings(db),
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
  // K4: the absence-message switches and the school's templates.
  absenceEnabled: z.enum(["0", "1"]).optional(),
  absenceWhatsapp: z.enum(["0", "1"]).optional(),
  absenceTitleEn: z.string().trim().max(120).optional().or(z.literal("")),
  absenceTitleAr: z.string().trim().max(120).optional().or(z.literal("")),
  absenceBodyEn: z.string().trim().max(1000).optional().or(z.literal("")),
  absenceBodyAr: z.string().trim().max(1000).optional().or(z.literal("")),
  // K6: the AI study helper switch + the written-agreement record.
  aiEnabled: z.enum(["0", "1"]).optional(),
  aiAgreementNote: z.string().trim().max(500).optional().or(z.literal("")),
  aiAgreementDate: z.string().trim().max(40).optional().or(z.literal("")),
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
    const absenceUpdates: Record<string, string> = {}
    for (const [k, v] of Object.entries(body)) {
      if (k === "welfareOfficerUserId" || k === "welfareBackupUserId" || k === "welfareWorkPhone") continue
      if (k === "absenceEnabled" && v !== undefined && v !== "") absenceUpdates[K4_SETTINGS.enabled] = v as string
      else if (k === "absenceWhatsapp" && v !== undefined && v !== "") absenceUpdates[K4_SETTINGS.whatsapp] = v as string
      else if (k === "absenceTitleEn" && v !== undefined && v !== "") absenceUpdates[K4_SETTINGS.titleEn] = v as string
      else if (k === "absenceTitleAr" && v !== undefined && v !== "") absenceUpdates[K4_SETTINGS.titleAr] = v as string
      else if (k === "absenceBodyEn" && v !== undefined && v !== "") absenceUpdates[K4_SETTINGS.bodyEn] = v as string
      else if (k === "absenceBodyAr" && v !== undefined && v !== "") absenceUpdates[K4_SETTINGS.bodyAr] = v as string
      else if (k === "aiEnabled" && v !== undefined && v !== "") absenceUpdates[K6_SETTINGS.enabled] = v as string
      else if (k === "aiAgreementNote") absenceUpdates[K6_SETTINGS.agreementNote] = v as string
      else if (k === "aiAgreementDate") absenceUpdates[K6_SETTINGS.agreementDate] = v as string
      if (v !== undefined) data[k] = v === "" ? null : v
    }
    delete data.absenceEnabled
    delete data.absenceWhatsapp
    delete data.absenceTitleEn
    delete data.absenceTitleAr
    delete data.absenceBodyEn
    delete data.absenceBodyAr
    delete data.aiEnabled
    delete data.aiAgreementNote
    delete data.aiAgreementDate

    // L3.7: the AI helper may switch ON only with a written agreement — the
    // note filled and a real date that is not in the future. Switching OFF
    // always works, and an empty note or date CLEARS the stored text. The
    // check uses the values THIS request leaves in force (the sent ones
    // when present, otherwise the stored ones).
    const switchOn = body.aiEnabled === "1"
    const clearingAgreement = (body.aiAgreementNote === "" || body.aiAgreementDate === "") && !switchOn
    if (switchOn || clearingAgreement) {
      const stored = await aiHelperSettings(db)
      const note = body.aiAgreementNote !== undefined ? body.aiAgreementNote : stored.agreementNote
      const dateStr = body.aiAgreementDate !== undefined ? body.aiAgreementDate : stored.agreementDate
      if (switchOn) {
        if (!note.trim()) {
          return fail("VALIDATION_ERROR", "The AI helper needs the written agreement note before it can be switched on", 422)
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
          return fail("VALIDATION_ERROR", "The AI helper needs the agreement date (YYYY-MM-DD) before it can be switched on", 422)
        }
        const parsed = new Date(`${dateStr.trim()}T00:00:00Z`)
        if (Number.isNaN(parsed.getTime())) {
          return fail("VALIDATION_ERROR", "The agreement date is not a real date", 422)
        }
        const today = new Date().toISOString().slice(0, 10)
        if (dateStr.trim() > today) {
          return fail("VALIDATION_ERROR", "The agreement date cannot be in the future", 422)
        }
      }
    }

    // L1.4: a named person is checked only when this request changes the
    // name. The form sends both names every time, so a closed account must
    // never stand in the way of saving a phone number.
    const officerId = body.welfareOfficerUserId === undefined ? school.welfareOfficerUserId : body.welfareOfficerUserId || null
    const backupId = body.welfareBackupUserId === undefined ? school.welfareBackupUserId : body.welfareBackupUserId || null
    if (officerId && officerId === backupId) {
      return fail("VALIDATION_ERROR", "The welfare officer and the backup cannot be the same person", 422)
    }
    for (const [label, id, before] of [["welfare officer", officerId, school.welfareOfficerUserId], ["backup welfare officer", backupId, school.welfareBackupUserId]] as const) {
      if (id && id !== before && !(await activeWelfareOfficer(id))) {
        return fail("VALIDATION_ERROR", `The ${label} must hold the welfare officer role on an open account`, 422)
      }
    }
    if (body.welfareOfficerUserId !== undefined) data.welfareOfficerUserId = officerId
    if (body.welfareBackupUserId !== undefined) data.welfareBackupUserId = backupId

    const updated = await db.$transaction(async (tx) => {
      const saved = await tx.school.update({ where: { id: school.id }, data })
      for (const [key, value] of Object.entries(absenceUpdates)) {
        await tx.setting.upsert({ where: { key }, update: { value }, create: { key, value } })
      }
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


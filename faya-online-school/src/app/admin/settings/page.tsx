import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { welfareSetting } from "@/lib/concern-settings"
import { absenceSettings } from "@/lib/absence-settings"
import { aiHelperSettings } from "@/lib/ai-settings"
import { SettingsClient } from "@/components/app/settings-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function SettingsPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "settings:read")) return <ForbiddenScreen />

  const school = await db.school.findFirst()
  if (!school) return <ForbiddenScreen />

  const [activeYear, activeTerm, workPhone, absence, aiHelper] = await Promise.all([
    db.academicYear.findFirst({ where: { isActive: true } }),
    db.term.findFirst({ where: { isActive: true } }),
    welfareSetting(db),
    absenceSettings(db),
    aiHelperSettings(db),
  ])

  // The naming selects need the active WELFARE_OFFICER holders.
  const candidates = await db.userRole.findMany({
    where: { role: { key: "WELFARE_OFFICER" }, user: { isActive: true } },
    select: { user: { select: { id: true, fullName: true, email: true } } },
    orderBy: { user: { fullName: "asc" } },
  })

  return (
    <SettingsClient
      aiHelper={aiHelper}
      absence={absence}
      welfare={{
        officerUserId: school.welfareOfficerUserId,
        backupUserId: school.welfareBackupUserId,
        workPhone,
        officerValid: !school.welfareOfficerUserId || candidates.some((c) => c.user.id === school.welfareOfficerUserId),
        backupValid: !school.welfareBackupUserId || candidates.some((c) => c.user.id === school.welfareBackupUserId),
        candidates: candidates.map((c) => ({ id: c.user.id, fullName: c.user.fullName, email: c.user.email })),
      }}
      school={{
        id: school.id,
        name: school.name,
        nameAr: school.nameAr,
        code: school.code,
        timezone: school.timezone,
        defaultLocale: school.defaultLocale,
        address: school.address,
        addressAr: school.addressAr,
        phone: school.phone,
        email: school.email,
      }}
      activeYear={activeYear ? { name: activeYear.name, startDate: activeYear.startDate.toISOString(), endDate: activeYear.endDate.toISOString() } : null}
      activeTerm={activeTerm ? { name: activeTerm.name, startDate: activeTerm.startDate.toISOString(), endDate: activeTerm.endDate.toISOString() } : null}
      canManage={hasPermission(session.perms, "settings:manage")}
    />
  )
}

import { db } from "@/lib/prisma"
import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { SettingsClient } from "@/components/app/settings-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export const instant = false

export default async function SettingsPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "settings:read")) return <ForbiddenScreen />

  const school = await db.school.findFirst()
  if (!school) return <ForbiddenScreen />

  const [activeYear, activeTerm] = await Promise.all([
    db.academicYear.findFirst({ where: { isActive: true } }),
    db.term.findFirst({ where: { isActive: true } }),
  ])

  return (
    <SettingsClient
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

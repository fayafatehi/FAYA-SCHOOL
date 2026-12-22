import { db } from "@/lib/prisma"
import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { StaffClient } from "@/components/app/staff-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function StaffPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "staff:read")) return <ForbiddenScreen />

  const departments = await db.department.findMany({ orderBy: { name: "asc" } })

  return (
    <StaffClient
      departments={departments.map((d) => ({ id: d.id, name: d.name, nameAr: d.nameAr }))}
      can={{
        create: hasPermission(session.perms, "staff:create"),
        update: hasPermission(session.perms, "staff:update"),
        delete: hasPermission(session.perms, "staff:delete"),
      }}
      canHr={{
        read: hasPermission(session.perms, "hr:read"),
        manage: hasPermission(session.perms, "hr:manage"),
      }}
    />
  )
}

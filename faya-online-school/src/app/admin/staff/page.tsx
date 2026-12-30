import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { canInvite, staffRolesToGive } from "@/lib/invitations"
import { hasPermission } from "@/lib/rbac"
import { StaffClient } from "@/components/app/staff-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function StaffPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "staff:read")) return <ForbiddenScreen />

  const mayInvite = canInvite(session.perms, "EMPLOYEE")
  const roles = mayInvite ? await db.role.findMany({ orderBy: { key: "asc" }, select: { key: true, name: true, nameAr: true } }) : []
  const departments = await db.department.findMany({ orderBy: { name: "asc" } })

  return (
    <StaffClient
      departments={departments.map((d) => ({ id: d.id, name: d.name, nameAr: d.nameAr }))}
      can={{
        create: hasPermission(session.perms, "staff:create"),
        update: hasPermission(session.perms, "staff:update"),
        delete: hasPermission(session.perms, "staff:delete"),
      }}
      inviteRoles={mayInvite ? staffRolesToGive(session.roles, roles) : null}
      canHr={{
        read: hasPermission(session.perms, "hr:read"),
        manage: hasPermission(session.perms, "hr:manage"),
      }}
    />
  )
}

import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { HrClient } from "@/components/app/hr-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** Phase 7 admin: HR & Payroll — salaries, payroll runs, payslips, leave approvals. */
export default async function HrPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "hr:read")) return <ForbiddenScreen />

  const departments = await db.department.findMany({ orderBy: { name: "asc" } })

  return (
    <HrClient
      departments={departments.map((d) => ({ id: d.id, name: d.name, nameAr: d.nameAr }))}
      canManage={hasPermission(session.perms, "hr:manage")}
    />
  )
}

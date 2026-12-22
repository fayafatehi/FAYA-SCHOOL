import { db } from "@/lib/prisma"
import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { FinanceClient } from "@/components/app/finance-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export const instant = false

export default async function FinancePage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "finance:read")) return <ForbiddenScreen />

  const students = await db.student.findMany({
    where: { status: { in: ["ACTIVE", "APPLICANT"] } },
    select: { id: true, fullName: true, fullNameAr: true, studentNo: true },
    orderBy: { studentNo: "asc" },
  })

  return <FinanceClient students={students} canManage={hasPermission(session.perms, "finance:manage")} />
}

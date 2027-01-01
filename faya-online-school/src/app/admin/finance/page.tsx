import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { staffHasPermission } from "@/lib/student-access"
import { getWallets } from "@/lib/wallets"
import { FinanceClient } from "@/components/app/finance-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function FinancePage() {
  const session = await getFreshSession()
  if (!session || !staffHasPermission(session.roles, "finance:read")) return <ForbiddenScreen />

  const [students, academicYears, gradeLevels, wallets] = await Promise.all([
    db.student.findMany({
      where: { status: { in: ["ACTIVE", "APPLICANT"] } },
      select: { id: true, fullName: true, fullNameAr: true, studentNo: true },
      orderBy: { studentNo: "asc" },
    }),
    db.academicYear.findMany({
      select: { id: true, name: true, nameAr: true, isActive: true },
      orderBy: { startDate: "desc" },
    }),
    db.gradeLevel.findMany({
      select: { id: true, name: true, nameAr: true },
      orderBy: { level: "asc" },
    }),
    // M2: the school's wallets for the pay dialog.
    getWallets(),
  ])

  return (
    <FinanceClient
      students={students}
      academicYears={academicYears}
      gradeLevels={gradeLevels}
      wallets={wallets}
      canManage={hasPermission(session.perms, "finance:manage")}
      // S5: the waiting-for-approval list and its buttons need finance:approve.
      canApprove={staffHasPermission(session.roles, "finance:approve")}
    />
  )
}

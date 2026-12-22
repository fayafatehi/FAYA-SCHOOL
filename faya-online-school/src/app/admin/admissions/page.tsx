import { db } from "@/lib/prisma"
import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { AdmissionsClient } from "@/components/app/admissions-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export const instant = false

export default async function AdmissionsPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "admissions:read")) return <ForbiddenScreen />

  const classes = await db.classRoom
    .findMany({ where: { isActive: true }, orderBy: [{ gradeLevel: { level: "asc" } }, { section: "asc" }] })
    .then((cs) => cs.map((c) => ({ id: c.id, name: c.name, nameAr: c.nameAr })))

  return <AdmissionsClient classes={classes} canManage={hasPermission(session.perms, "admissions:manage")} />
}

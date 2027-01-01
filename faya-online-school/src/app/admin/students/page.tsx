import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { getDictionary } from "@/lib/i18n"
import { getLocale } from "@/lib/i18n"
import { hasPermission } from "@/lib/rbac"
import { staffHasPermission } from "@/lib/student-access"
import { StudentsClient } from "@/components/app/students-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function StudentsPage() {
  const session = await getFreshSession()
  if (!session || !staffHasPermission(session.roles, "students:read")) return <ForbiddenScreen />

  const locale = await getLocale()
  const dict = getDictionary(locale)
  void dict

  const classes = await db.classRoom.findMany({
    where: { isActive: true },
    include: { gradeLevel: true },
    orderBy: [{ gradeLevel: { level: "asc" } }, { section: "asc" }],
  })

  return (
    <StudentsClient
      classes={classes.map((c) => ({ id: c.id, name: c.name, nameAr: c.nameAr }))}
      can={{
        create: hasPermission(session.perms, "students:create"),
        update: hasPermission(session.perms, "students:update"),
        delete: hasPermission(session.perms, "students:delete"),
      }}
      // T2: classes:manage may fill a full class over capacity, after the
      // screen asks. staffHasPermission because session.perms also holds the
      // PARENT role's permissions.
      classesManage={staffHasPermission(session.roles, "classes:manage")}
    />
  )
}

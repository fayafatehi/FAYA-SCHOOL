import { redirect } from "next/navigation"
import Link from "next/link"
import { School } from "lucide-react"

import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/prisma"
import { hasAnyPermission } from "@/lib/rbac"
import { AdminHeader } from "@/components/app/admin-header"
import { SidebarContent } from "@/components/app/nav"
import { ForbiddenScreen } from "@/components/app/forbidden"

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession()
  if (!session) redirect("/login?next=/admin")

  // Phase 9 security remediation (F-5): the admin area is staff-only. Portal-only
  // roles (student/parent/teacher) are bounced to their portal — previously any
  // authenticated session could browse the admin shell.
  const PORTAL_ONLY_ROLES = new Set(["STUDENT", "PARENT", "TEACHER"])
  if (session.roles.length > 0 && session.roles.every((r) => PORTAL_ONLY_ROLES.has(r))) {
    redirect("/portal")
  }

  const [school, notifications] = await Promise.all([
    db.school.findFirst(),
    db.notification.findMany({
      where: { userId: session.sub },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
  ])

  // Roles with no platform permission at all -> access denied screen
  const meaningfulPerms = ["dashboard:read", "students:read", "staff:read", "finance:read", "users:read"]
  if (!hasAnyPermission(session.perms, meaningfulPerms)) {
    return <ForbiddenScreen />
  }

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="bg-sidebar sticky top-0 hidden h-screen w-60 shrink-0 flex-col md:flex">
        <Link href="/admin" className="flex items-center gap-2.5 border-b border-white/10 px-5 py-4">
          <span className="bg-sidebar-primary text-sidebar-primary-foreground flex size-9 items-center justify-center rounded-lg">
            <School className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-white">
              {session.locale === "ar" ? school?.nameAr : school?.name}
            </div>
            <div className="text-white/60 text-[11px]">School Management</div>
          </div>
        </Link>
        <div className="flex-1 overflow-y-auto">
          <SidebarContent perms={session.perms} />
        </div>
        <div className="border-t border-white/10 px-5 py-3">
          <div className="text-white/50 text-[10px]">FAYA-Online-School v0.1.0</div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <AdminHeader
          user={{ name: session.name, nameAr: session.nameAr, email: session.email, roles: session.roles }}
          perms={session.perms}
          schoolName={school?.name ?? "FAYA"}
          schoolNameAr={school?.nameAr ?? "فايا"}
          notifications={notifications.map((n) => ({
            id: n.id,
            title: n.title,
            titleAr: n.titleAr,
            body: n.body,
            bodyAr: n.bodyAr,
            type: n.type,
            link: n.link,
            readAt: n.readAt ? n.readAt.toISOString() : null,
            createdAt: n.createdAt.toISOString(),
          }))}
        />
        <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  )
}

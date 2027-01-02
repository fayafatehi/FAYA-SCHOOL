import { redirect } from "next/navigation"
import Link from "next/link"

import { getFreshSession } from "@/lib/auth/fresh-session"
import { db } from "@/lib/prisma"
import { hiddenAreas } from "@/lib/areas"
import { hasAnyPermission } from "@/lib/rbac"
import { BrandMark } from "@/components/brand/logo"
import { AdminHeader } from "@/components/app/admin-header"
import { SidebarContent } from "@/components/app/nav"
import { ForbiddenScreen } from "@/components/app/forbidden"

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getFreshSession()
  if (!session) redirect("/login?next=/admin")

  // U1: a person whose staff role must set up two-step sign-in lands on the
  // set-up page — every page does (see mfa-gate.ts).
  if (session.mfaSetupRequired) redirect("/portal/security?setup=1")

  // Phase 9 security remediation (F-5): the admin area is staff-only. Portal-only
  // roles (student/parent/teacher) are bounced to their portal — previously any
  // authenticated session could browse the admin shell.
  const PORTAL_ONLY_ROLES = new Set(["STUDENT", "PARENT", "TEACHER"])
  if (session.roles.length > 0 && session.roles.every((r) => PORTAL_ONLY_ROLES.has(r))) {
    redirect("/portal")
  }

  // U4: the hidden areas are read once per request; the menu, the dashboard
  // cards and the pages all share this one read.
  const [school, notifications, hidden] = await Promise.all([
    db.school.findFirst(),
    db.notification.findMany({
      where: { userId: session.sub },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
    hiddenAreas(db),
  ])
  const hiddenList = [...hidden]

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
          <BrandMark className="size-9" />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-white">
              {session.locale === "ar" ? school?.nameAr : school?.name}
            </div>
            <div className="text-white/60 text-xs">School Management</div>
          </div>
        </Link>
        <div className="flex-1 overflow-y-auto">
          <SidebarContent perms={session.perms} hidden={hiddenList} />
        </div>
        <div className="border-t border-white/10 px-5 py-3">
          <div className="text-white/50 text-xs">FAYA-Online-School v0.1.0</div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <AdminHeader
          user={{ name: session.name, nameAr: session.nameAr, email: session.email, roles: session.roles }}
          perms={session.perms}
          hidden={hiddenList}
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

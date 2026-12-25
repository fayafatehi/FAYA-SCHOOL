import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { getParentChildren } from "@/lib/portal"

/**
 * GET /api/v1/assistant/achievements — FUT-09 portal endpoint.
 * STUDENT: own badge shelf + portfolio. PARENT: the same per child.
 * Everyone else (staff) uses the admin APIs; the role filter keeps this
 * endpoint family-only, mirroring /api/v1/assistant/study-coach.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    let targets: { studentId: string; fullName: string; fullNameAr: string | null; studentNo: string }[] = []

    if (g.session.roles.includes("STUDENT") && !g.session.roles.includes("TEACHER")) {
      const self = await db.student.findUnique({
        where: { userId: g.session.sub },
        select: { id: true, fullName: true, fullNameAr: true, studentNo: true },
      })
      if (self) targets = [{ studentId: self.id, fullName: self.fullName, fullNameAr: self.fullNameAr, studentNo: self.studentNo }]
    } else if (g.session.roles.includes("PARENT")) {
      const children = await getParentChildren(g.session.sub)
      if (children.length > 0) {
        const rows = await db.student.findMany({
          where: { id: { in: children.map((c) => c.studentId) } },
          select: { id: true, fullName: true, fullNameAr: true, studentNo: true },
          orderBy: { fullName: "asc" },
        })
        targets = rows.map((r) => ({ studentId: r.id, fullName: r.fullName, fullNameAr: r.fullNameAr, studentNo: r.studentNo }))
      }
    } else {
      return fail("FORBIDDEN", "Family accounts only", 403)
    }

    const ids = targets.map((t) => t.studentId)
    const isParent = g.session.roles.includes("PARENT")
    const [badges, portfolio] = await Promise.all([
      db.studentBadge.findMany({
        where: { studentId: { in: ids }, revokedAt: null },
        orderBy: { awardedAt: "desc" },
        select: {
          studentId: true, id: true, awardedAt: true, note: true, awardedById: true,
          badge: { select: { code: true, name: true, nameAr: true, description: true, descriptionAr: true, icon: true, color: true } },
        },
      }),
      db.portfolioItem.findMany({
        where: { studentId: { in: ids } },
        orderBy: { date: "desc" },
        select: {
          studentId: true, id: true, kind: true, title: true, titleAr: true, description: true, descriptionAr: true,
          fileName: true, fileUrl: true, date: true, createdById: true,
          // D3 — students and parents see the comments on every item, with
          // who wrote them and when. The screen renders them; a parent can
          // never modify an item, a student only what they added themselves.
          comments: { orderBy: { createdAt: "asc" }, select: { id: true, body: true, createdAt: true, author: { select: { fullName: true, fullNameAr: true } } } },
        },
      }),
    ])

    return ok({
      role: isParent ? "PARENT" : "STUDENT",
      students: targets.map((t) => ({
        studentId: t.studentId,
        fullName: t.fullName,
        fullNameAr: t.fullNameAr,
        studentNo: t.studentNo,
        badges: badges.filter((b) => b.studentId === t.studentId).map((b) => ({
          id: b.id,
          awardedAt: b.awardedAt,
          note: b.note,
          auto: b.awardedById === null,
          code: b.badge.code,
          name: b.badge.name,
          nameAr: b.badge.nameAr,
          description: b.badge.description,
          descriptionAr: b.badge.descriptionAr,
          icon: b.badge.icon,
          color: b.badge.color,
        })),
        portfolio: portfolio.filter((p) => p.studentId === t.studentId).map((p) => ({
          id: p.id,
          kind: p.kind,
          title: p.title,
          titleAr: p.titleAr,
          description: p.description,
          descriptionAr: p.descriptionAr,
          fileName: p.fileName,
          hasFile: p.fileUrl !== null,
          date: p.date,
          // Only what the viewer added themselves — for a parent always false.
          canModify: !isParent && p.createdById === g.session.sub,
          comments: p.comments.map((c) => ({
            id: c.id,
            body: c.body,
            createdAt: c.createdAt,
            authorName: c.author.fullName,
            authorNameAr: c.author.fullNameAr,
          })),
        })),
      })),
    })
  })
}

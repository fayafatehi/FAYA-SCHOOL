// Who sees which announcement. Every page and route that lists announcements
// goes through this file; tests/announcement-audience.test.ts checks that.
import type { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { hasPermission } from "@/lib/rbac"

export const ANNOUNCEMENT_AUDIENCES = ["ALL", "TEACHERS", "STUDENTS", "PARENTS", "STAFF"] as const
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number]

export interface AnnouncementViewer {
  roles: string[]
  perms: string[]
}

/** Audiences a role belongs to. Any role that is not listed is a staff role. */
const ROLE_AUDIENCES: Record<string, AnnouncementAudience[]> = {
  STUDENT: ["STUDENTS"],
  PARENT: ["PARENTS"],
  TEACHER: ["TEACHERS", "STAFF"],
}

/**
 * Audiences this viewer may read. A visitor (null) reads ALL only. Whoever
 * manages the list (managePerm) reads every audience.
 */
export function audiencesFor(viewer: AnnouncementViewer | null, managePerm = "announcements:manage"): AnnouncementAudience[] {
  if (!viewer) return ["ALL"]
  if (hasPermission(viewer.perms, managePerm)) return [...ANNOUNCEMENT_AUDIENCES]
  const own = viewer.roles.flatMap((role) => ROLE_AUDIENCES[role] ?? ["STAFF" as const])
  return [...new Set<AnnouncementAudience>(["ALL", ...own])]
}

/** Announcements this viewer may read now: their audiences, already published. */
export function visibleAnnouncementsWhere(viewer: AnnouncementViewer | null, now = new Date()): Prisma.AnnouncementWhereInput {
  return { audience: { in: audiencesFor(viewer) }, publishAt: { lte: now } }
}

/** Newest announcements for this viewer, pinned first. Pass null for the public website. */
export function listVisibleAnnouncements(viewer: AnnouncementViewer | null, take: number, now = new Date()) {
  return db.announcement.findMany({
    where: visibleAnnouncementsWhere(viewer, now),
    orderBy: [{ pinned: "desc" }, { publishAt: "desc" }],
    take,
  })
}

/** Everything, including announcements not published yet. For the management screen only. */
export function listAllAnnouncements(take: number) {
  return db.announcement.findMany({ orderBy: [{ pinned: "desc" }, { publishAt: "desc" }], take })
}

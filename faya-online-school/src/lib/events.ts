// Who sees which calendar event: the same audience rule as announcements.
// Every page and route that lists events uses eventAudienceWhere;
// tests/event-audience.test.ts checks that.
import type { Prisma } from "@prisma/client"

import { audiencesFor, type AnnouncementAudience, type AnnouncementViewer } from "@/lib/announcements"

/** An event saved with no audience is for everyone, as it always was. */
export function eventsForAudiences(audiences: AnnouncementAudience[]): Prisma.EventWhereInput {
  return { OR: [{ audience: null }, { audience: { in: audiences } }] }
}

/** Events this viewer may see. Pass null for the public website. */
export function eventAudienceWhere(viewer: AnnouncementViewer | null): Prisma.EventWhereInput {
  return eventsForAudiences(audiencesFor(viewer, "calendar:manage"))
}

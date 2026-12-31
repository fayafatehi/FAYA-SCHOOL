// K3 (plan v3): message review — the shared gate and the conversation query.
//
// WHO may review: exactly the accounts holding the SCHOOL_ADMIN or the
// PRINCIPAL role. The check is on the ROLE KEYS, never on the permission
// alone — a SUPER_ADMIN whose account does not itself hold one of those two
// roles is refused, even though their role would carry "*" in the catalog.
// One function, used by every review route and page.
import { db } from "@/lib/prisma"

export function canReviewMessages(roles: string[]): boolean {
  return roles.includes("SCHOOL_ADMIN") || roles.includes("PRINCIPAL")
}

export interface ReviewedMessage {
  id: string
  subject: string
  body: string
  createdAt: string
  readAt: string | null
  sender: { id: string; name: string }
  recipient: { id: string; name: string }
}

/** The conversations of one person (their sent and received messages inside
 *  the period) or of one class (the messages of the class's student
 *  accounts). READ ONLY: nothing here touches readAt. */
export async function reviewedConversations(args: {
  targetKind: "PERSON" | "CLASS"
  targetId: string
  from: Date
  to: Date
}): Promise<ReviewedMessage[]> {
  let userIds: string[]
  if (args.targetKind === "PERSON") {
    userIds = [args.targetId]
  } else {
    const students = await db.student.findMany({
      where: { currentClassRoomId: args.targetId },
      select: { userId: true },
    })
    userIds = students.map((s) => s.userId).filter((v): v is string => Boolean(v))
    if (userIds.length === 0) return []
  }

  const rows = await db.message.findMany({
    where: {
      OR: [{ senderId: { in: userIds } }, { recipientId: { in: userIds } }],
      createdAt: { gte: args.from, lte: args.to },
    },
    orderBy: { createdAt: "asc" },
    take: 200,
    include: {
      sender: { select: { id: true, fullName: true } },
      recipient: { select: { id: true, fullName: true } },
    },
  })
  return rows.map((m) => ({
    id: m.id,
    subject: m.subject,
    body: m.body,
    createdAt: m.createdAt.toISOString(),
    readAt: m.readAt?.toISOString() ?? null,
    sender: { id: m.sender.id, name: m.sender.fullName },
    recipient: { id: m.recipient.id, name: m.recipient.fullName },
  }))
}

// Portal messaging: inbox / sent listing + conversation-policy-checked sending.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import {
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getStudentScope,
  getParentChildren,
  canMessage,
} from "@/lib/portal"

const createSchema = z.object({
  recipientId: z.string().min(1),
  subject: z.string().trim().min(1).max(150),
  body: z.string().trim().min(1).max(4000),
})

/** GET /api/v1/messages?box=inbox|sent (default inbox) */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const box = url.searchParams.get("box") === "sent" ? "sent" : "inbox"
    const where = box === "inbox" ? { recipientId: g.session.sub } : { senderId: g.session.sub }

    const rows = await db.message.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        sender: { select: { id: true, fullName: true } },
        recipient: { select: { id: true, fullName: true } },
      },
    })

    return ok({
      box,
      items: rows.map((m) => {
        const other = box === "inbox" ? m.sender : m.recipient
        return {
          id: m.id,
          subject: m.subject,
          body: m.body,
          readAt: m.readAt,
          createdAt: m.createdAt,
          // Resolved user relations so the UI can render and reply to either
          // party; `other` is kept for backwards compatibility.
          sender: { id: m.sender.id, name: m.sender.fullName },
          recipient: { id: m.recipient.id, name: m.recipient.fullName },
          other: { id: other.id, name: other.fullName },
          unread: box === "inbox" && !m.readAt,
        }
      }),
    })
  })
}

/** POST /api/v1/messages — send a message through the canMessage() policy. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())

    const recipient = await db.user.findUnique({
      where: { id: body.recipientId },
      include: { roles: { include: { role: { select: { key: true } } } } },
    })
    if (!recipient) return fail("NOT_FOUND", "Recipient not found", 404)

    const senderRoles = g.session.roles
    const recipientRoles = recipient.roles.map((r) => r.role.key)

    // Build the pair context: class rooms taught by the teacher side, and class
    // rooms of the student/parent side.
    const teacherClassRoomIds: string[] = []
    if (senderRoles.includes("TEACHER")) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (employee) teacherClassRoomIds.push(...(await getTeacherClassRoomIds(employee.id)))
    } else if (recipientRoles.includes("TEACHER")) {
      const employee = await getTeacherEmployee(recipient.id)
      if (employee) teacherClassRoomIds.push(...(await getTeacherClassRoomIds(employee.id)))
    }

    const studentClassRoomIds: string[] = []
    if (senderRoles.includes("STUDENT")) {
      const scope = await getStudentScope(g.session.sub)
      if (scope?.classRoomId) studentClassRoomIds.push(scope.classRoomId)
    } else if (senderRoles.includes("PARENT")) {
      const children = await getParentChildren(g.session.sub)
      studentClassRoomIds.push(...children.map((c) => c.classRoomId).filter((id): id is string => Boolean(id)))
    } else if (recipientRoles.includes("STUDENT")) {
      const scope = await getStudentScope(recipient.id)
      if (scope?.classRoomId) studentClassRoomIds.push(scope.classRoomId)
    } else if (recipientRoles.includes("PARENT")) {
      const children = await getParentChildren(recipient.id)
      studentClassRoomIds.push(...children.map((c) => c.classRoomId).filter((id): id is string => Boolean(id)))
    }

    if (
      !canMessage({
        senderRoles,
        recipientRoles,
        teacherClassRoomIds,
        studentClassRoomIds,
      })
    ) {
      return fail("FORBIDDEN", "You can only message linked teachers, parents or students", 403)
    }

    const message = await db.message.create({
      data: {
        senderId: g.session.sub,
        recipientId: recipient.id,
        subject: body.subject,
        body: body.body,
      },
    })

    await db.notification.create({
      data: {
        userId: recipient.id,
        title: "New message",
        titleAr: "رسالة جديدة",
        body: `${g.session.name} — ${body.subject}`,
        type: "INFO",
        link: "/portal",
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Message",
      entityId: message.id,
      // K3: the subject is message text — the audit log records who wrote to
      // whom, never the words. The bell keeps the subject (only the
      // recipient sees it).
      meta: { recipientId: recipient.id },
      ip: getClientIp(req),
    })

    return ok({ id: message.id }, 201)
  })
}

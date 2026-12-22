import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const assignSchema = z.object({
  classRoomId: z.string(),
  subjectId: z.string(),
  teacherId: z.string().optional().or(z.literal("")),
})

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "classes:manage")
    if (isGuardFailure(g)) return g.response

    const body = assignSchema.parse(await req.json())

    const cs = await db.classSubject.upsert({
      where: { classRoomId_subjectId: { classRoomId: body.classRoomId, subjectId: body.subjectId } },
      create: { classRoomId: body.classRoomId, subjectId: body.subjectId, teacherId: body.teacherId || null },
      update: { teacherId: body.teacherId || null },
      include: { subject: true },
    })

    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "ClassSubject", entityId: cs.id, meta: { classRoomId: body.classRoomId, subjectId: body.subjectId }, ip: getClientIp(req) })
    return ok({ id: cs.id, subject: cs.subject }, 201)
  })
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const g = await guard(req, "classes:manage")
    if (isGuardFailure(g)) return g.response
    const url = new URL(req.url)
    const id = url.searchParams.get("id")
    if (!id) return ok(null, 422)

    await db.classSubject.delete({ where: { id } })
    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "ClassSubject", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}

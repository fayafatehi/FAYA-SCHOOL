// Single discussion thread: read with posts, reply, resolve/close (teacher).
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getTeacherEmployee, getStudentScope, getParentChildren } from "@/lib/portal"

const ADMIN_ROLES = new Set(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "ACADEMIC_MANAGER"])

const replySchema = z.object({
  body: z.string().trim().min(1).max(5000),
  isAnswer: z.boolean().default(false),
})

const patchSchema = z.object({
  resolved: z.boolean(),
})

function primaryRole(roles: string[]): string {
  if (roles.includes("TEACHER")) return "TEACHER"
  if (roles.includes("STUDENT")) return "STUDENT"
  if (roles.includes("PARENT")) return "PARENT"
  return "ADMIN"
}

async function loadThread(id: string) {
  return db.discussionThread.findUnique({
    where: { id },
    include: { course: { select: { status: true, classRoomId: true, teacherId: true } } },
  })
}

async function canSeeCourse(
  session: { sub: string; roles: string[] },
  course: { status: string; classRoomId: string | null; teacherId: string | null }
): Promise<boolean> {
  const isAdmin = session.roles.some((r) => ADMIN_ROLES.has(r))
  if (isAdmin) return true
  if (session.roles.includes("TEACHER")) {
    const employee = await getTeacherEmployee(session.sub)
    if (!employee) return false
    if (course.teacherId === employee.id) return true
    if (!course.classRoomId) return true
    const classIds = await db.classRoom
      .findMany({
        where: { OR: [{ homeroomTeacherId: employee.id }, { classSubjects: { some: { teacherId: employee.id } } }] },
        select: { id: true },
      })
      .then((rs) => rs.map((r) => r.id))
    return course.status === "PUBLISHED" && classIds.includes(course.classRoomId)
  }
  if (session.roles.includes("STUDENT")) {
    const scope = await getStudentScope(session.sub)
    return course.status === "PUBLISHED" && (!course.classRoomId || course.classRoomId === scope?.classRoomId)
  }
  if (session.roles.includes("PARENT")) {
    const children = await getParentChildren(session.sub)
    const classIds = [...new Set(children.map((c) => c.classRoomId).filter((v): v is string => !!v))]
    return course.status === "PUBLISHED" && (!course.classRoomId || classIds.includes(course.classRoomId))
  }
  return false
}

/** GET /api/v1/discussions/[id] — thread with all posts (author names included). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const thread = await loadThread(id)
    if (!thread) return fail("NOT_FOUND", "Thread not found", 404)
    if (!(await canSeeCourse(g.session, thread.course))) return fail("FORBIDDEN", "You cannot view this thread", 403)

    const [author, posts] = await Promise.all([
      db.user.findUnique({ where: { id: thread.authorId }, select: { fullName: true, fullNameAr: true } }),
      db.discussionPost.findMany({
        where: { threadId: id },
        orderBy: { createdAt: "asc" },
        include: { author: { select: { fullName: true, fullNameAr: true } } },
      }),
    ])

    return ok({
      thread: {
        id: thread.id,
        courseId: thread.courseId,
        title: thread.title,
        body: thread.body,
        resolved: thread.resolved,
        createdAt: thread.createdAt,
        author: { id: thread.authorId, name: author?.fullName ?? "", nameAr: author?.fullNameAr ?? null, role: thread.authorRole },
      },
      posts: posts.map((p) => ({
        id: p.id,
        body: p.body,
        isAnswer: p.isAnswer,
        createdAt: p.createdAt,
        author: { id: p.authorId, name: p.author.fullName, nameAr: p.author.fullNameAr, role: p.authorRole },
      })),
    })
  })
}

/** POST /api/v1/discussions/[id] — reply; teachers may flag the reply as the answer. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const thread = await loadThread(id)
    if (!thread) return fail("NOT_FOUND", "Thread not found", 404)
    if (!(await canSeeCourse(g.session, thread.course))) return fail("FORBIDDEN", "You cannot reply to this thread", 403)

    const body = replySchema.parse(await req.json())
    const isTeacher = g.session.roles.includes("TEACHER")
    const isAdmin = g.session.roles.some((r) => ADMIN_ROLES.has(r))
    // Only teachers/admins can mark a post as the official answer.
    const isAnswer = body.isAnswer && (isTeacher || isAdmin)

    const post = await db.discussionPost.create({
      data: {
        threadId: id,
        authorId: g.session.sub,
        authorRole: primaryRole(g.session.roles),
        body: body.body,
        isAnswer,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "DiscussionPost",
      entityId: post.id,
      meta: { threadId: id, isAnswer },
      ip: getClientIp(req),
    })

    return ok({ id: post.id }, 201)
  })
}

/** PATCH /api/v1/discussions/[id] — resolve / reopen a thread (author-teacher or staff). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const thread = await loadThread(id)
    if (!thread) return fail("NOT_FOUND", "Thread not found", 404)
    if (!(await canSeeCourse(g.session, thread.course))) return fail("FORBIDDEN", "You cannot update this thread", 403)

    const isTeacher = g.session.roles.includes("TEACHER")
    const isAdmin = g.session.roles.some((r) => ADMIN_ROLES.has(r))
    if (!isTeacher && !isAdmin && thread.authorId !== g.session.sub) {
      return fail("FORBIDDEN", "Only the thread author or teaching staff can resolve it", 403)
    }

    const body = patchSchema.parse(await req.json())
    await db.discussionThread.update({ where: { id }, data: { resolved: body.resolved } })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "DiscussionThread",
      entityId: id,
      meta: { resolved: body.resolved },
      ip: getClientIp(req),
    })

    return ok({ id, resolved: body.resolved })
  })
}

// Course discussion forums (Phase 6): students ask questions, teachers and
// classmates reply, teachers mark answers. Threads are course-scoped and the
// course visibility rules match the lessons GET route.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getTeacherEmployee, getStudentScope, getParentChildren } from "@/lib/portal"

const ADMIN_ROLES = new Set(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "ACADEMIC_MANAGER"])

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

function primaryRole(roles: string[]): string {
  if (roles.includes("TEACHER")) return "TEACHER"
  if (roles.includes("STUDENT")) return "STUDENT"
  if (roles.includes("PARENT")) return "PARENT"
  return "ADMIN"
}

const threadSchema = z.object({
  courseId: z.string().min(1),
  title: z.string().trim().min(3).max(150),
  body: z.string().trim().min(1).max(5000),
})

/** GET /api/v1/discussions?courseId= — threads for one course (newest activity first). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const courseId = url.searchParams.get("courseId") ?? ""
    if (!courseId) return fail("VALIDATION_ERROR", "courseId is required", 422)

    const course = await db.course.findUnique({
      where: { id: courseId },
      select: { status: true, classRoomId: true, teacherId: true },
    })
    if (!course) return fail("NOT_FOUND", "Course not found", 404)
    if (!(await canSeeCourse(g.session, course))) return fail("FORBIDDEN", "You cannot view this course forum", 403)

    const threads = await db.discussionThread.findMany({
      where: { courseId },
      orderBy: [{ createdAt: "desc" }],
      include: {
        author: { select: { id: true, fullName: true, fullNameAr: true } },
        posts: { orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true, isAnswer: true } },
      },
    })

    return ok({
      items: threads.map((t) => ({
        id: t.id,
        title: t.title,
        body: t.body,
        resolved: t.resolved,
        createdAt: t.createdAt,
        author: { id: t.author.id, name: t.author.fullName, nameAr: t.author.fullNameAr, role: t.authorRole },
        replyCount: t.posts.length,
        hasAnswer: t.posts.some((p) => p.isAnswer),
        lastActivityAt: t.posts.length ? t.posts[t.posts.length - 1].createdAt : t.createdAt,
      })),
    })
  })
}

/** POST /api/v1/discussions — open a new thread (students, teachers, parents with course access). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const body = threadSchema.parse(await req.json())
    const course = await db.course.findUnique({
      where: { id: body.courseId },
      select: { status: true, classRoomId: true, teacherId: true },
    })
    if (!course) return fail("NOT_FOUND", "Course not found", 404)
    if (!(await canSeeCourse(g.session, course))) return fail("FORBIDDEN", "You cannot post in this course forum", 403)

    const thread = await db.discussionThread.create({
      data: {
        courseId: body.courseId,
        authorId: g.session.sub,
        authorRole: primaryRole(g.session.roles),
        title: body.title,
        body: body.body,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "DiscussionThread",
      entityId: thread.id,
      meta: { courseId: body.courseId },
      ip: getClientIp(req),
    })

    return ok({ id: thread.id }, 201)
  })
}

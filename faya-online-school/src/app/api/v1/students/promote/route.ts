import { z } from "zod"

import { db } from "@/lib/prisma"
import { putChildInClass, ClassFullError, ClassNotAvailableError } from "@/lib/class-seats"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { applyReviews, evaluatePromotions, planRetention, type PromotionStudentInput } from "@/lib/promotion"

const promoteSchema = z.object({
  sourceYearId: z.string(),
  targetYearId: z.string(),
  mappings: z
    .array(z.object({ fromClassId: z.string(), toClassId: z.string() }))
    .min(1),
  minAttendancePct: z.number().min(0).max(100).optional(),
  dryRun: z.boolean().default(true),
  studentIds: z.array(z.string()).optional(),
  // Staff's own choice for students with no attendance to judge by.
  reviews: z.array(z.object({ studentId: z.string(), decision: z.enum(["PROMOTE", "HELD_BACK"]) })).default([]),
  // T2: somebody with classes:manage may promote over capacity.
  overCapacity: z.boolean().optional(),
})

/**
 * POST /api/v1/students/promote
 * dryRun=true  -> evaluation preview (no writes)
 * dryRun=false -> commits: closes source enrollments, creates target enrollments
 *                 (promoted students in the mapped class, held-back students in
 *                 a same-grade target class), updates the students' current class.
 *                 Students in manual review are left exactly as they are.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "students:update")
    if (isGuardFailure(g)) return g.response
    const body = promoteSchema.parse(await req.json())

    const [sourceYear, targetYear] = await Promise.all([
      db.academicYear.findUnique({ where: { id: body.sourceYearId } }),
      db.academicYear.findUnique({ where: { id: body.targetYearId } }),
    ])
    if (!sourceYear || !targetYear) return fail("VALIDATION_ERROR", "Unknown academic year", 422)
    if (sourceYear.id === targetYear.id) {
      return fail("VALIDATION_ERROR", "Target year must differ from source year", 422)
    }

    // Validate mappings point at classes of the target year.
    const targetClasses = await db.classRoom.findMany({
      where: { id: { in: body.mappings.map((m) => m.toClassId) }, academicYearId: targetYear.id },
      include: { gradeLevel: true },
    })
    const validToIds = new Set(targetClasses.map((c) => c.id))
    const sourceClassIds = body.mappings.map((m) => m.fromClassId)
    const sourceClasses = await db.classRoom.findMany({
      where: { id: { in: sourceClassIds }, academicYearId: sourceYear.id },
      include: { gradeLevel: true },
    })
    const validFromIds = new Set(sourceClasses.map((c) => c.id))
    const cleanMappings = body.mappings.filter((m) => validFromIds.has(m.fromClassId) && validToIds.has(m.toClassId))
    if (cleanMappings.length === 0) {
      return fail("VALIDATION_ERROR", "No valid class mappings between the selected years", 422)
    }

    // All target-year classes (for grade-retention placement of held-back students).
    const allTargetClasses = await db.classRoom.findMany({
      where: { academicYearId: targetYear.id },
      select: { id: true, gradeLevelId: true },
    })

    // Students enrolled in the source classes for the source year.
    const enrollments = await db.enrollment.findMany({
      where: { classRoomId: { in: [...validFromIds] }, academicYearId: sourceYear.id, status: "ACTIVE" },
      include: { student: true },
    })

    const scoped = body.studentIds ? enrollments.filter((e) => body.studentIds!.includes(e.studentId)) : enrollments

    // Attendance aggregates per student for the source year.
    const studentsForEval: PromotionStudentInput[] = []
    for (const e of scoped) {
      const agg = await db.attendanceRecord.groupBy({
        by: ["status"],
        where: { studentId: e.studentId, session: { date: { gte: sourceYear.startDate, lte: sourceYear.endDate } } },
        _count: { _all: true },
      })
      const count = (s: string) => agg.find((a) => a.status === s)?._count._all ?? 0
      studentsForEval.push({
        studentId: e.studentId,
        fullName: e.student.fullName,
        fullNameAr: e.student.fullNameAr,
        status: e.student.status,
        currentClassRoomId: e.classRoomId,
        attended: count("PRESENT") + count("LATE"),
        excused: count("EXCUSED"),
        totalRecords: agg.reduce((sum, a) => sum + a._count._all, 0),
      })
    }

    const decisions = planRetention(
      applyReviews(
        evaluatePromotions(studentsForEval, {
          mappings: cleanMappings,
          minAttendancePct: body.minAttendancePct,
        }),
        body.reviews,
        cleanMappings
      ),
      sourceClasses.map((c) => ({ id: c.id, gradeLevelId: c.gradeLevelId })),
      allTargetClasses
    )

    const promoted = decisions.filter((d) => d.decision === "PROMOTE")
    const heldBack = decisions.filter((d) => d.decision === "HELD_BACK")

    // T2: the WHOLE plan is counted before anything moves — taken, coming
    // and free per target class. When a class would end over capacity and
    // overCapacity is not allowed, nothing is promoted.
    const seatPlan: { toClassId: string; capacity: number; taken: number; coming: number; free: number }[] = []
    let overFull: { classRoomId: string; capacity: number; taken: number; coming: number } | null = null
    for (const cls of targetClasses) {
      const comingHere = [...promoted, ...heldBack].filter((d) => d.toClassId === cls.id).length
      const takenNow = await db.enrollment.count({ where: { classRoomId: cls.id, status: "ACTIVE" } })
      const plan = { toClassId: cls.id, capacity: cls.capacity, taken: takenNow, coming: comingHere, free: Math.max(0, cls.capacity - takenNow - comingHere) }
      seatPlan.push(plan)
      if (takenNow + comingHere > cls.capacity) overFull = { classRoomId: cls.id, capacity: cls.capacity, taken: takenNow, coming: comingHere }
    }
    if (body.dryRun) {
      return ok({ dryRun: true, decisions, counts: summarize(decisions), seatPlan })
    }
    if (overFull && !body.overCapacity) {
      return fail("CLASS_FULL", "A target class would be over its capacity — nothing was promoted", 409, {
        classRoomId: overFull.classRoomId,
        capacity: overFull.capacity,
        taken: overFull.taken,
        coming: overFull.coming,
      })
    }
    let done = 0
    let retained = 0
    try {
    for (const d of promoted) {
      await db.$transaction(
        async (tx) => {
          await tx.enrollment.updateMany({
            where: { studentId: d.studentId, academicYearId: sourceYear.id, status: "ACTIVE" },
            data: { status: "COMPLETED" },
          })
          // T2: the placement through the ONE function (the seat was counted
          // in the plan above; overCapacity is checked again here).
          await putChildInClass(tx, { studentId: d.studentId, classRoomId: d.toClassId!, academicYearId: targetYear.id, overCapacity: body.overCapacity })
        },
        { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
      )
      done++
    }

    // Held-back students repeat the grade: close the source-year enrollment and
    // enroll them in the target-year class of the same grade level. When no such
    // class exists the enrollment is skipped and the decision carries the
    // NO_RETENTION_CLASS reason.
    for (const d of heldBack) {
      const retentionClassId = d.toClassId
      if (!retentionClassId) continue
      await db.$transaction(
        async (tx) => {
          await tx.enrollment.updateMany({
            where: { studentId: d.studentId, academicYearId: sourceYear.id, status: "ACTIVE" },
            data: { status: "COMPLETED" },
          })
          await putChildInClass(tx, { studentId: d.studentId, classRoomId: retentionClassId, academicYearId: targetYear.id, overCapacity: body.overCapacity })
        },
        { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
      )
      retained++
    }
    } catch (err) {
      if (err instanceof ClassFullError) {
        return fail("CLASS_FULL", "A target class would be over its capacity — nothing else was promoted", 409, { capacity: err.info.capacity, taken: err.info.taken })
      }
      if (err instanceof ClassNotAvailableError) {
        return fail("VALIDATION_ERROR", "A target class cannot take this enrolment", 422)
      }
      throw err
    }

    await logAudit({
      userId: g.session.sub,
      action: "PROMOTE",
      entity: "Student",
      meta: {
        sourceYearId: sourceYear.id,
        targetYearId: targetYear.id,
        promoted: done,
        retained,
        heldBack: decisions.filter((d) => d.decision === "HELD_BACK").length,
        manualReview: decisions.filter((d) => d.decision === "MANUAL_REVIEW").length,
        decidedByStaff: decisions.filter((d) => d.reason === "STAFF_DECISION").map((d) => ({ studentId: d.studentId, decision: d.decision })),
      },
      ip: getClientIp(req),
    })

    return ok({ dryRun: false, promoted: done, retained, decisions, counts: summarize(decisions) })
  })
}

function summarize(decisions: { decision: string }[]) {
  return {
    promote: decisions.filter((d) => d.decision === "PROMOTE").length,
    heldBack: decisions.filter((d) => d.decision === "HELD_BACK").length,
    skipped: decisions.filter((d) => d.decision === "SKIPPED").length,
    manualReview: decisions.filter((d) => d.decision === "MANUAL_REVIEW").length,
  }
}

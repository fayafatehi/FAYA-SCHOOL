// T2: ONE function puts a child into a class. Every writer uses it — POST
// students, PUT students/[id], students/[id]/status (back to ACTIVE),
// admissions/[id]/enroll, students/promote, and the import of T4 — so the
// seat rules can never be bypassed: the class must exist, be active, belong
// to the year of the enrolment, and have a free seat (taken seats are the
// ACTIVE enrolments of that class; a child already in the class needs no
// second seat). The check runs inside the CALLER's transaction, and a full
// class answers 409 CLASS_FULL unless somebody with classes:manage forces
// overCapacity — that choice is logged with the numbers.
import { Prisma, PrismaClient } from "@prisma/client"

export const CLASS_FULL = "CLASS_FULL"

export interface SeatCheckResult {
  classRoomId: string
  academicYearId: string
  capacity: number
  taken: number
}

export class ClassFullError extends Error {
  constructor(readonly info: SeatCheckResult) {
    super("The class is full")
  }
}

export class ClassNotAvailableError extends Error {
  constructor(readonly reason: "NOT_FOUND" | "INACTIVE" | "OTHER_YEAR") {
    super("The class cannot take this enrolment")
  }
}

type SeatClient = Prisma.TransactionClient

/**
 * The count of taken seats: the ACTIVE enrolments of that class (optionally
 * excluding one student — a child who is already in the class needs no
 * second seat).
 */
export async function takenSeats(tx: SeatClient, classRoomId: string, excludeStudentId?: string | null): Promise<number> {
  return tx.enrollment.count({
    where: {
      classRoomId,
      status: "ACTIVE",
      ...(excludeStudentId ? { studentId: { not: excludeStudentId } } : {}),
    },
  })
}

/**
 * Puts a child into a class: checks the rules, then writes
 * Student.currentClassRoomId and the Enrollment row TOGETHER (upserting the
 * enrolment for the year when the child returns to a class). Runs inside the
 * caller's transaction. Throws ClassFullError / ClassNotAvailableError —
 * the caller turns them into answers.
 */
export async function putChildInClass(
  tx: SeatClient,
  args: {
    studentId: string
    classRoomId: string
    academicYearId: string
    /** The caller's permission: classes:manage may pass overCapacity. */
    overCapacity?: boolean
  },
): Promise<SeatCheckResult> {
  const cls = await tx.classRoom.findUnique({ where: { id: args.classRoomId } })
  if (!cls) throw new ClassNotAvailableError("NOT_FOUND")
  if (!cls.isActive) throw new ClassNotAvailableError("INACTIVE")
  if (cls.academicYearId !== args.academicYearId) throw new ClassNotAvailableError("OTHER_YEAR")

  // A child who is already in the class needs no second seat.
  const alreadyIn = (await tx.enrollment.count({ where: { classRoomId: cls.id, studentId: args.studentId, status: "ACTIVE" } })) > 0
  const taken = await takenSeats(tx, cls.id, args.studentId)
  if (!alreadyIn && taken >= cls.capacity && !args.overCapacity) {
    throw new ClassFullError({ classRoomId: cls.id, academicYearId: args.academicYearId, capacity: cls.capacity, taken })
  }

  await tx.student.update({ where: { id: args.studentId }, data: { currentClassRoomId: cls.id } })
  await tx.enrollment.upsert({
    where: { studentId_academicYearId: { studentId: args.studentId, academicYearId: args.academicYearId } },
    create: { studentId: args.studentId, classRoomId: cls.id, academicYearId: args.academicYearId, status: "ACTIVE" },
    update: { classRoomId: cls.id, status: "ACTIVE" },
  })
  return { classRoomId: cls.id, academicYearId: args.academicYearId, capacity: cls.capacity, taken: alreadyIn ? taken : taken + 1 }
}

/**
 * The free seats of a grade this year: the capacity of its active classes,
 * minus the ACTIVE enrolments in them, minus the APPROVED applications for
 * that grade that are not enrolled yet.
 */
export async function freeSeatsOfGrade(
  db: Prisma.TransactionClient | PrismaClient,
  gradeLevelId: string,
): Promise<{ capacity: number; enrolled: number; approvedWaiting: number; free: number }> {
  type Db = Prisma.TransactionClient | PrismaClient
  const dbc = db as Db
  const year = await dbc.academicYear.findFirst({ where: { isActive: true }, select: { id: true } })
  if (!year) return { capacity: 0, enrolled: 0, approvedWaiting: 0, free: 0 }
  const classes = await dbc.classRoom.findMany({
    where: { gradeLevelId, academicYearId: year.id, isActive: true },
    select: { id: true, capacity: true },
  })
  const capacity = classes.reduce((sum, c) => sum + c.capacity, 0)
  const enrolled = await dbc.enrollment.count({
    where: { classRoomId: { in: classes.map((c) => c.id) }, status: "ACTIVE" },
  })
  const approvedWaiting = await dbc.admissionApplication.count({
    where: { targetGradeLevelId: gradeLevelId, status: "APPROVED", studentId: null },
  })
  return { capacity, enrolled, approvedWaiting, free: Math.max(0, capacity - enrolled - approvedWaiting) }
}


// What every route that puts a child into a class says when the class cannot
// take the child, and who may go over its capacity. One place, so that no
// route forgets the permission.
import { fail } from "@/lib/api"
import { ClassFullError, ClassNotAvailableError, type SeatCheckResult } from "@/lib/class-seats"
import { staffHasPermission } from "@/lib/student-access"

/** Going over the capacity: asked for, AND by somebody who manages classes. */
export function mayOverfill(roles: string[], asked: boolean | undefined): boolean {
  return asked === true && staffHasPermission(roles, "classes:manage")
}

/** The answer for a class that is full or cannot be used. null: another error. */
export function seatAnswer(err: unknown, roles: string[]): Response | null {
  if (err instanceof ClassFullError) {
    return fail("CLASS_FULL", "The class is full", 409, { classRoomId: err.info.classRoomId, capacity: err.info.capacity, taken: err.info.taken, canOverCapacity: staffHasPermission(roles, "classes:manage") })
  }
  if (err instanceof ClassNotAvailableError) {
    const message = err.reason === "OTHER_YEAR" ? "The class belongs to another school year" : err.reason === "INACTIVE" ? "The class is not active" : "Class not found"
    return fail("VALIDATION_ERROR", message, 422)
  }
  if (err instanceof Error && err.message === "NO_ACTIVE_YEAR") return fail("VALIDATION_ERROR", "No active school year — make one under Academic years first", 422)
  return null
}

/** For the log: the numbers, when a child was put in over the capacity. */
export function overCapacityMeta(seat: SeatCheckResult | null): { overCapacity?: { capacity: number; taken: number } } {
  return seat && seat.taken > seat.capacity ? { overCapacity: { capacity: seat.capacity, taken: seat.taken } } : {}
}

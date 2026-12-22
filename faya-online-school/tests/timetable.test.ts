import { toMinutes, timeRangesOverlap, findConflict, isSchoolDay, SCHOOL_DAYS } from "@/lib/timetable"

const slot = (
  over: Partial<{
    id: string
    dayOfWeek: number
    startTime: string
    endTime: string
    classRoomId: string
    teacherId: string | null
    room: string | null
  }> = {}
) => ({
  id: "s1",
  dayOfWeek: 0,
  startTime: "08:00",
  endTime: "08:45",
  classRoomId: "classA",
  teacherId: "teacher1",
  room: null as string | null,
  ...over,
})

describe("timetable time helpers", () => {
  it("converts HH:mm to minutes", () => {
    expect(toMinutes("08:00")).toBe(480)
    expect(toMinutes("07:45")).toBe(465)
    expect(toMinutes("bad")).toBe(-1)
  })

  it("detects overlapping and touching ranges", () => {
    expect(timeRangesOverlap("08:00", "08:45", "08:30", "09:15")).toBe(true)
    expect(timeRangesOverlap("08:00", "08:45", "08:45", "09:30")).toBe(false) // touching, not overlapping
    expect(timeRangesOverlap("08:00", "08:45", "09:00", "09:45")).toBe(false)
    expect(timeRangesOverlap("bad", "08:45", "08:00", "08:45")).toBe(false)
  })
})

describe("findConflict", () => {
  it("flags class double-booking on the same day", () => {
    const candidate = { classRoomId: "classA", dayOfWeek: 0, startTime: "08:30", endTime: "09:15", teacherId: "teacher2" }
    const result = findConflict(candidate, [slot()])
    expect(result.conflict).toBe(true)
    expect(result.reason).toBe("CLASS")
  })

  it("flags teacher double-booking across classes", () => {
    const candidate = { classRoomId: "classB", dayOfWeek: 0, startTime: "08:30", endTime: "09:15", teacherId: "teacher1" }
    const result = findConflict(candidate, [slot()])
    expect(result.conflict).toBe(true)
    expect(result.reason).toBe("TEACHER")
  })

  it("allows the same teacher in another class at a different time", () => {
    const candidate = { classRoomId: "classB", dayOfWeek: 0, startTime: "09:00", endTime: "09:45", teacherId: "teacher1" }
    expect(findConflict(candidate, [slot()]).conflict).toBe(false)
  })

  it("ignores other days and teachers without conflict", () => {
    const candidate = { classRoomId: "classB", dayOfWeek: 1, startTime: "08:00", endTime: "08:45", teacherId: "teacher9" }
    expect(findConflict(candidate, [slot()]).conflict).toBe(false)
  })

  it("can ignore the slot being edited", () => {
    const candidate = { classRoomId: "classA", dayOfWeek: 0, startTime: "08:00", endTime: "08:45", teacherId: "teacher1" }
    expect(findConflict(candidate, [slot()], { ignoreSlotId: "s1" }).conflict).toBe(false)
  })

  it("treats an invalid time range as a conflict for the caller to surface", () => {
    const candidate = { classRoomId: "classA", dayOfWeek: 0, startTime: "09:00", endTime: "08:00", teacherId: "teacher2" }
    expect(findConflict(candidate, []).conflict).toBe(true)
  })

  it("flags a room double-booking across different classes", () => {
    const candidate = { classRoomId: "classB", dayOfWeek: 0, startTime: "08:30", endTime: "09:15", teacherId: "teacher2", room: "R1" }
    const result = findConflict(candidate, [slot({ room: "R1" })])
    expect(result.conflict).toBe(true)
    expect(result.reason).toBe("ROOM")
    expect(result.withSlotId).toBe("s1")
  })

  it("compares rooms case-insensitively ignoring surrounding whitespace", () => {
    const candidate = { classRoomId: "classB", dayOfWeek: 0, startTime: "08:30", endTime: "09:15", teacherId: "teacher2", room: " r1 " }
    expect(findConflict(candidate, [slot({ room: "R1" })]).reason).toBe("ROOM")
  })

  it("ignores rooms that differ, are empty, or on another day/time", () => {
    const base = { classRoomId: "classB", dayOfWeek: 0, startTime: "08:30", endTime: "09:15", teacherId: "teacher2" }
    expect(findConflict({ ...base, room: "R2" }, [slot({ room: "R1" })]).conflict).toBe(false)
    expect(findConflict({ ...base, room: "R1" }, [slot({ room: null })]).conflict).toBe(false)
    expect(findConflict({ ...base, room: undefined }, [slot({ room: "R1" })]).conflict).toBe(false)
    expect(findConflict({ ...base, room: "R1", dayOfWeek: 1 }, [slot({ room: "R1" })]).conflict).toBe(false)
    expect(findConflict({ ...base, room: "R1", startTime: "09:00", endTime: "09:45" }, [slot({ room: "R1" })]).conflict).toBe(false)
  })

  it("reports CLASS before ROOM when both apply", () => {
    const candidate = { classRoomId: "classA", dayOfWeek: 0, startTime: "08:30", endTime: "09:15", teacherId: "teacher2", room: "R1" }
    expect(findConflict(candidate, [slot({ room: "R1" })]).reason).toBe("CLASS")
  })
})

describe("school week", () => {
  it("Sunday..Thursday are school days; Friday/Saturday are not", () => {
    expect(SCHOOL_DAYS).toEqual([0, 1, 2, 3, 4])
    for (const d of SCHOOL_DAYS) expect(isSchoolDay(d)).toBe(true)
    expect(isSchoolDay(5)).toBe(false)
    expect(isSchoolDay(6)).toBe(false)
  })
})

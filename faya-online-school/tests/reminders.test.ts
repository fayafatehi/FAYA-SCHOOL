// P8-10 reminders helpers tests: due windows, money formatting, target counts.
import { dueWindow, formatMoney, reminderTargets } from "@/lib/reminders"

describe("dueWindow", () => {
  it("starts at midnight today and ends at midnight + daysAhead", () => {
    const from = new Date(2026, 0, 15, 14, 30, 45)
    expect(dueWindow(0, from).start).toEqual(new Date(2026, 0, 15, 0, 0, 0, 0))
    expect(dueWindow(7, from).start).toEqual(new Date(2026, 0, 15, 0, 0, 0, 0))
    expect(dueWindow(7, from).end).toEqual(new Date(2026, 0, 22, 0, 0, 0, 0))
    expect(dueWindow(30, from).end).toEqual(new Date(2026, 1, 14, 0, 0, 0, 0))
  })

  it("zero days gives an empty window (start equals end)", () => {
    const { start, end } = dueWindow(0, new Date(2026, 5, 10, 9, 0))
    expect(start).toEqual(new Date(2026, 5, 10, 0, 0, 0, 0))
    expect(end).toEqual(start)
  })

  it("rolls over month and year boundaries", () => {
    expect(dueWindow(3, new Date(2025, 11, 30)).end).toEqual(new Date(2026, 0, 2, 0, 0, 0, 0))
    expect(dueWindow(1, new Date(2026, 0, 31)).end).toEqual(new Date(2026, 1, 1, 0, 0, 0, 0))
  })

  it("defaults to today when from is omitted", () => {
    const { start } = dueWindow(7)
    const now = new Date()
    expect([start.getFullYear(), start.getMonth(), start.getDate()]).toEqual([now.getFullYear(), now.getMonth(), now.getDate()])
    expect(start.getHours()).toBe(0)
    expect(start.getMinutes()).toBe(0)
  })
})

describe("formatMoney", () => {
  it("adds thousands separators and the YER suffix", () => {
    expect(formatMoney(12500)).toBe("12,500 YER")
    expect(formatMoney(1234567.89)).toBe("1,234,567.89 YER")
  })

  it("handles zero and fractional amounts", () => {
    expect(formatMoney(0)).toBe("0 YER")
    expect(formatMoney(1234.5)).toBe("1,234.5 YER")
  })
})

describe("reminderTargets", () => {
  it("dedupes students and counts contacts", () => {
    const rows = [
      { studentId: "s1", parentId: "g1", contact: "0771000001" },
      { studentId: "s1", parentId: "g2", contact: "0771000002" },
      { studentId: "s2", parentId: "g2", contact: "0771000003" },
    ]
    expect(reminderTargets(rows)).toEqual({ uniqueStudents: 2, withContact: 3, withoutContact: 0 })
  })

  it("counts rows with missing or blank contacts", () => {
    const rows = [
      { studentId: "s1", parentId: "g1", contact: "0771" },
      { studentId: "s1", parentId: "g2", contact: "   " },
      { studentId: "s2", parentId: "g3", contact: "" },
      { studentId: "s3" },
    ]
    expect(reminderTargets(rows)).toEqual({ uniqueStudents: 3, withContact: 1, withoutContact: 3 })
  })

  it("handles empty input", () => {
    expect(reminderTargets([])).toEqual({ uniqueStudents: 0, withContact: 0, withoutContact: 0 })
  })
})

// Phase 7 library helpers: overdue fine computation and loan status resolution.
import { computeFine, loanStatus } from "@/lib/library"

const MS_PER_DAY = 86_400_000

// Fixed instants so the tests never depend on the current time.
const dueJan1 = new Date("2026-01-01T12:00:00.000Z")

describe("computeFine", () => {
  it("charges nothing when returned before the due date", () => {
    const early = new Date(dueJan1.getTime() - 3 * MS_PER_DAY)
    expect(computeFine(dueJan1, early)).toBe(0)
  })

  it("charges nothing for a same-day return", () => {
    expect(computeFine(dueJan1, new Date("2026-01-01T12:00:00.000Z"))).toBe(0)
    // A few hours late is still less than a full day overdue.
    const hoursLate = new Date(dueJan1.getTime() + 5 * 60 * 60 * 1000)
    expect(computeFine(dueJan1, hoursLate)).toBe(0)
  })

  it("charges one fine unit per full day overdue", () => {
    const sevenDays = new Date(dueJan1.getTime() + 7 * MS_PER_DAY)
    expect(computeFine(dueJan1, sevenDays)).toBe(7)
  })

  it("floors partial days", () => {
    const dayAndAHalf = new Date(dueJan1.getTime() + 1.5 * MS_PER_DAY)
    expect(computeFine(dueJan1, dayAndAHalf)).toBe(1)
  })

  it("multiplies by a custom fine-per-day rate", () => {
    const threeDays = new Date(dueJan1.getTime() + 3 * MS_PER_DAY)
    expect(computeFine(dueJan1, threeDays, 2.5)).toBe(7.5)
  })

  it("rounds the result to 2 decimals", () => {
    const threeDays = new Date(dueJan1.getTime() + 3 * MS_PER_DAY)
    // 3 * 1.111 = 3.333 -> 3.33
    expect(computeFine(dueJan1, threeDays, 1.111)).toBe(3.33)
    // 3 * 0.333 = 0.999 -> 1
    expect(computeFine(dueJan1, threeDays, 0.333)).toBe(1)
  })

  it("never produces a negative fine", () => {
    const wayEarly = new Date(dueJan1.getTime() - 100 * MS_PER_DAY)
    expect(computeFine(dueJan1, wayEarly)).toBe(0)
  })
})

describe("loanStatus", () => {
  const futureDue = { returnedAt: null, dueAt: new Date(Date.now() + 7 * MS_PER_DAY) }
  const pastDue = { returnedAt: null, dueAt: new Date(Date.now() - 2 * MS_PER_DAY) }

  it("reports RETURNED whenever a return date exists, even if late", () => {
    expect(loanStatus({ returnedAt: new Date(Date.now() - MS_PER_DAY), dueAt: new Date(Date.now() - 9 * MS_PER_DAY) })).toBe("RETURNED")
  })

  it("reports OVERDUE for an open loan past its due date", () => {
    expect(loanStatus(pastDue)).toBe("OVERDUE")
  })

  it("reports ACTIVE for an open loan not yet due", () => {
    expect(loanStatus(futureDue)).toBe("ACTIVE")
  })
})

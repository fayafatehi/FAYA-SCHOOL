import {
  shouldNotifyFor,
  alertWindowStart,
  EW_NOTIFY_WINDOW_DAYS,
} from "@/lib/early-warning-notify"

describe("early-warning notify dedupe rule (FUT-06 batch 3)", () => {
  const now = new Date("2026-12-24T10:00:00.000Z")

  it("notifies when the student was never alerted", () => {
    expect(shouldNotifyFor(null, now)).toBe(true)
  })

  it("suppresses a re-alert inside the 7-day window", () => {
    const twoDaysAgo = new Date(now)
    twoDaysAgo.setDate(twoDaysAgo.getDate() - 2)
    expect(shouldNotifyFor(twoDaysAgo, now)).toBe(false)
  })

  it("re-alerts after the window has passed", () => {
    const eightDaysAgo = new Date(now)
    eightDaysAgo.setDate(eightDaysAgo.getDate() - (EW_NOTIFY_WINDOW_DAYS + 1))
    expect(shouldNotifyFor(eightDaysAgo, now)).toBe(true)
  })

  it("treats the window boundary as still suppressed (inclusive)", () => {
    const exactly = alertWindowStart(now)
    expect(shouldNotifyFor(exactly, now)).toBe(false)
  })

  it("honours a custom window size", () => {
    const threeDaysAgo = new Date(now)
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3)
    expect(shouldNotifyFor(threeDaysAgo, now, 2)).toBe(true)
    expect(shouldNotifyFor(threeDaysAgo, now, 7)).toBe(false)
  })

  it("alertWindowStart subtracts whole days", () => {
    const start = alertWindowStart(new Date("2026-12-24T10:30:00.000Z"))
    expect(start.toISOString()).toBe("2026-12-17T10:30:00.000Z")
  })
})

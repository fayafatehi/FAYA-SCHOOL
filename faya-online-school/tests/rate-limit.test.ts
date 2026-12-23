// Phase 9 security tests: fixed-window in-memory rate limiter.
// Pure module (Date.now + Map); unique keys per test avoid cross-test buckets.
import { rateLimit } from "@/lib/rate-limit"

describe("fixed-window rate limiter", () => {
  const now = Date.now()

  it("allows requests under the limit", () => {
    const key = `rl-under-${now}`
    expect(rateLimit(key, 5, 60_000).allowed).toBe(true)
    expect(rateLimit(key, 5, 60_000).allowed).toBe(true)
    expect(rateLimit(key, 5, 60_000).allowed).toBe(true)
  })

  it("blocks requests once the limit is exhausted", () => {
    const key = `rl-over-${now}`
    for (let i = 0; i < 3; i++) {
      expect(rateLimit(key, 3, 60_000).allowed).toBe(true)
    }
    const blocked = rateLimit(key, 3, 60_000)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSec).toBeGreaterThan(0)
    expect(blocked.retryAfterSec).toBeLessThanOrEqual(60)
  })

  it("stays blocked while the window is open", () => {
    const key = `rl-stays-${now}`
    rateLimit(key, 1, 60_000)
    expect(rateLimit(key, 1, 60_000).allowed).toBe(false)
    expect(rateLimit(key, 1, 60_000).allowed).toBe(false)
  })

  it("isolates different keys", () => {
    const a = `rl-iso-a-${now}`
    const b = `rl-iso-b-${now}`
    rateLimit(a, 1, 60_000)
    expect(rateLimit(a, 1, 60_000).allowed).toBe(false)
    // Key b was never used: still allowed despite a being exhausted.
    expect(rateLimit(b, 1, 60_000).allowed).toBe(true)
  })

  it("reports retryAfterSec as 0 while allowed", () => {
    const key = `rl-ok-${now}`
    const first = rateLimit(key, 2, 60_000)
    expect(first.allowed).toBe(true)
    expect(first.retryAfterSec).toBe(0)
  })

  it("blocks the next request when the limit is 0", () => {
    const key = `rl-zero-${now}`
    // First request seeds the bucket (count starts at 1); max=0 blocks from then on.
    expect(rateLimit(key, 0, 60_000).allowed).toBe(true)
    const result = rateLimit(key, 0, 60_000)
    expect(result.allowed).toBe(false)
    expect(result.retryAfterSec).toBeGreaterThan(0)
  })

  it("retryAfterSec counts down seconds, not milliseconds", () => {
    const key = `rl-units-${now}`
    rateLimit(key, 1, 30_000)
    const blocked = rateLimit(key, 1, 30_000)
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1)
    expect(blocked.retryAfterSec).toBeLessThanOrEqual(30)
  })
})

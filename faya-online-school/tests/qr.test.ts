import { generateCheckinToken, verifyCheckinToken, toDateKey, minutesSince } from "@/lib/qr"

// qr.ts reads AUTH_SECRET lazily (min 32 chars); provide a test-only secret.
process.env.AUTH_SECRET = process.env.AUTH_SECRET ?? "test-secret-0123456789abcdefghijklmnopqrstuvwxyz"

const CLASS_ID = "cls_test_123"

describe("QR check-in tokens", () => {
  const today = new Date(2026, 11, 22, 8, 30, 0) // 2026-12-22 local
  const tomorrow = new Date(2026, 11, 23, 8, 30, 0)

  it("round-trips a valid token for the same class and day", () => {
    const token = generateCheckinToken(CLASS_ID, today)
    const check = verifyCheckinToken(token, today)
    expect(check.valid).toBe(true)
    expect(check.classRoomId).toBe(CLASS_ID)
    expect(check.dateKey).toBe(toDateKey(today))
  })

  it("rejects expired tokens (used the next day)", () => {
    const token = generateCheckinToken(CLASS_ID, today)
    const check = verifyCheckinToken(token, tomorrow)
    expect(check.valid).toBe(false)
    expect(check.error).toBe("EXPIRED")
  })

  it("rejects tokens signed for a different secret", () => {
    const token = generateCheckinToken(CLASS_ID, today)
    const tampered = `${token.slice(0, -3)}AAA`
    const check = verifyCheckinToken(tampered, today)
    expect(check.valid).toBe(false)
    expect(check.error).toBe("BAD_SIGNATURE")
  })

  it("rejects malformed tokens", () => {
    expect(verifyCheckinToken("not-a-token", today).valid).toBe(false)
    expect(verifyCheckinToken("v1.only.two.parts", today).valid).toBe(false)
    expect(verifyCheckinToken("v2.abc.2026-12-22.AAAAAAAAAA", today).valid).toBe(false)
  })

  it("rejects tokens where the signature does not match class+date", () => {
    const token = generateCheckinToken(CLASS_ID, today)
    const other = token.replace(CLASS_ID, "cls_other")
    const check = verifyCheckinToken(other, today)
    expect(check.valid).toBe(false)
    expect(check.error).toBe("BAD_SIGNATURE")
  })
})

describe("minutesSince", () => {
  it("computes minutes from a HH:mm time on the same day", () => {
    const at = new Date(2026, 11, 22, 8, 0, 0)
    expect(minutesSince("07:45", at)).toBe(15)
    expect(minutesSince("08:00", at)).toBe(0)
    expect(minutesSince("09:30", at)).toBe(-90)
  })

  it("returns null for malformed input", () => {
    expect(minutesSince("ab:cd", new Date())).toBeNull()
  })
})

import { generateSecret, verifyTotp, totpCode, base32Decode, base32Encode } from "@/lib/auth/totp"

describe("TOTP (RFC 6238)", () => {
  it("round-trips base32 encoding", () => {
    const buf = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 128])
    expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true)
  })

  it("generates 6-digit codes for the current step", () => {
    const secret = generateSecret()
    const code = totpCode(secret)
    expect(code).toMatch(/^\d{6}$/)
    expect(verifyTotp(secret, code)).toBe(true)
  })

  it("accepts codes within the ±1 step window", () => {
    const secret = generateSecret()
    const now = Date.now()
    const prev = totpCode(secret, now - 30_000)
    const next = totpCode(secret, now + 30_000)
    expect(verifyTotp(secret, prev)).toBe(true)
    expect(verifyTotp(secret, next)).toBe(true)
  })

  it("rejects codes outside the window", () => {
    const secret = generateSecret()
    const stale = totpCode(secret, Date.now() - 120_000)
    expect(verifyTotp(secret, stale, 1)).toBe(false)
  })

  it("rejects malformed input", () => {
    const secret = generateSecret()
    expect(verifyTotp(secret, "abc")).toBe(false)
    expect(verifyTotp(secret, "12345")).toBe(false)
    expect(verifyTotp(secret, "")).toBe(false)
  })

  it("generates unique secrets", () => {
    expect(generateSecret()).not.toBe(generateSecret())
  })
})

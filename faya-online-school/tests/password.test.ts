// Phase 9 security tests: password hashing (bcryptjs, cost 10).
// A handful of hashes keeps the suite well inside the default timeout.
import { hashPassword, verifyPassword } from "@/lib/auth/password"

describe("password hashing", () => {
  it("verifies the correct password after hashing", async () => {
    const hash = await hashPassword("S3cret!Passw0rd")
    expect(await verifyPassword("S3cret!Passw0rd", hash)).toBe(true)
  }, 20000)

  it("rejects a wrong password", async () => {
    const hash = await hashPassword("S3cret!Passw0rd")
    expect(await verifyPassword("s3cret!passw0rd", hash)).toBe(false)
    expect(await verifyPassword("", hash)).toBe(false)
    expect(await verifyPassword("S3cret!Passw0rd ", hash)).toBe(false)
  }, 20000)

  it("never stores the plaintext", async () => {
    const hash = await hashPassword("very-obvious-password")
    expect(hash).not.toContain("very-obvious-password")
    expect(hash.startsWith("$2")).toBe(true) // bcrypt modular crypt format
    expect(hash.length).toBeGreaterThanOrEqual(59)
  }, 20000)

  it("salts hashes so identical passwords differ", async () => {
    const a = await hashPassword("same-password")
    const b = await hashPassword("same-password")
    expect(a).not.toBe(b)
    expect(await verifyPassword("same-password", a)).toBe(true)
    expect(await verifyPassword("same-password", b)).toBe(true)
  }, 20000)
})

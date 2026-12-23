// Phase 9 security tests: verification codes for receipts/report cards (P8-08).
// doc.v1.<kind>.<id>.<hmac-10> roundtrip + forgery rejection.
import { docCode, parseDocCode } from "@/lib/verify"

// verify.ts reads AUTH_SECRET lazily (min 32 chars); provide a test-only secret.
process.env.AUTH_SECRET = process.env.AUTH_SECRET ?? "test-secret-0123456789abcdefghijklmnopqrstuvwxyz"

describe("docCode / parseDocCode roundtrip", () => {
  it("round-trips a RECEIPT code", () => {
    const code = docCode("RECEIPT", "pay_42")
    const parsed = parseDocCode(code)
    expect(parsed).not.toBeNull()
    expect(parsed!.kind).toBe("RECEIPT")
    expect(parsed!.id).toBe("pay_42")
  })

  it("round-trips a REPORT code", () => {
    const code = docCode("REPORT", "stu_7")
    const parsed = parseDocCode(code)
    expect(parsed).not.toBeNull()
    expect(parsed!.kind).toBe("REPORT")
    expect(parsed!.id).toBe("stu_7")
  })

  it("produces the documented doc.v1 shape with a 10-char mac", () => {
    const parts = docCode("RECEIPT", "x1").split(".")
    expect(parts).toHaveLength(5)
    expect(parts[0]).toBe("doc")
    expect(parts[1]).toBe("v1")
    expect(parts[2]).toBe("RECEIPT")
    expect(parts[3]).toBe("x1")
    expect(parts[4]).toHaveLength(10)
  })

  it("is deterministic for the same kind+id", () => {
    expect(docCode("RECEIPT", "pay_42")).toBe(docCode("RECEIPT", "pay_42"))
  })

  it("differs between kinds for the same id", () => {
    expect(docCode("RECEIPT", "x1")).not.toBe(docCode("REPORT", "x1"))
  })
})

describe("parseDocCode forgery / malformed rejection", () => {
  it("rejects a tampered mac (wrong MAC)", () => {
    const code = docCode("RECEIPT", "pay_42")
    const forged = `${code.slice(0, -1)}${code.endsWith("A") ? "B" : "A"}`
    expect(parseDocCode(forged)).toBeNull()
  })

  it("rejects a code whose id was modified", () => {
    const code = docCode("RECEIPT", "pay_42")
    const parts = code.split(".")
    parts[3] = "pay_43"
    expect(parseDocCode(parts.join("."))).toBeNull()
  })

  it("rejects a wrong kind segment", () => {
    const code = docCode("RECEIPT", "pay_42")
    const parts = code.split(".")
    parts[2] = "INVOICE"
    expect(parseDocCode(parts.join("."))).toBeNull()
  })

  it("rejects a code signed for a different kind (mac mismatch)", () => {
    const code = docCode("RECEIPT", "pay_42")
    const parts = code.split(".")
    parts[2] = "REPORT"
    expect(parseDocCode(parts.join("."))).toBeNull()
  })

  it("rejects empty / garbage / wrong-shape input", () => {
    expect(parseDocCode("")).toBeNull()
    expect(parseDocCode("garbage")).toBeNull()
    expect(parseDocCode("a.b.c.d")).toBeNull()
    expect(parseDocCode("doc.v2.RECEIPT.pay_42.AAAAAAAAAA")).toBeNull()
    expect(parseDocCode("doc.v1.RECEIPT.pay_42")).toBeNull()
    expect(parseDocCode("doc.v1.RECEIPT..AAAAAAAAAA")).toBeNull()
  })

  it("accepts a code with surrounding whitespace (trimmed)", () => {
    const code = docCode("REPORT", "stu_7")
    expect(parseDocCode(`  ${code}  `)).not.toBeNull()
  })
})

// Document verification code contract (P9-01): format, forgery resistance,
// round trip, malformed input rejection.
process.env.AUTH_SECRET ||= "faya-test-secret-0123456789abcdef0123456789abcdef"

import { docCode, parseDocCode } from "@/lib/verify"

describe("doc verification codes", () => {
  it("round-trips receipt and report codes", () => {
    for (const kind of ["RECEIPT", "REPORT"] as const) {
      const code = docCode(kind, "inv_abc123")
      const parsed = parseDocCode(code)
      expect(parsed).toEqual({ kind, id: "inv_abc123" })
    }
  })

  it("uses the documented doc.v1.<kind>.<id>.<mac-10> format", () => {
    const parts = docCode("RECEIPT", "inv_1").split(".")
    expect(parts).toHaveLength(5)
    expect(parts[0]).toBe("doc")
    expect(parts[1]).toBe("v1")
    expect(parts[2]).toBe("RECEIPT")
    expect(parts[4]).toMatch(/^[0-9A-Z]{10}$/)
  })

  it("binds the MAC to kind and id", () => {
    const a = docCode("RECEIPT", "inv_1").split(".")[4]
    const b = docCode("REPORT", "inv_1").split(".")[4]
    const c = docCode("RECEIPT", "inv_2").split(".")[4]
    expect(a).not.toBe(b)
    expect(a).not.toBe(c)
  })

  it("rejects forged or malformed codes", () => {
    const genuine = docCode("RECEIPT", "inv_1")
    const forged = genuine.replace(/.$/, (ch) => (ch === "0" ? "1" : "0"))
    expect(parseDocCode(forged)).toBeNull()
    expect(parseDocCode("")).toBeNull()
    expect(parseDocCode("doc.v1.RECEIPT")).toBeNull()
    expect(parseDocCode("doc.v1.RECEIPT.inv_1")).toBeNull()
    expect(parseDocCode("doc.v1.BOGUS.inv_1.1234567890")).toBeNull()
    expect(parseDocCode("doc.v2.RECEIPT.inv_1.1234567890")).toBeNull()
    expect(parseDocCode("doc.v1.RECEIPT.inv_1.SHORTMAC89")).toBeNull()
  })
})

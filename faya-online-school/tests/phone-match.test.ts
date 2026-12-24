// Task 12 — phone comparison for guardian matching. One leading 0 counts the
// same as Yemen's country code (967) when comparing, so a number saved as
// "0777123456" matches "+967777123456". The functions are pure: saved phone
// numbers are never rewritten (the enrol route's no-rewrite behaviour is
// covered by tests/enroll-guardian.test.ts). These tests FAIL on the old
// normalizer, which only dropped a leading "00".

import { normalizePhone, phonesMatch } from "@/lib/phone"

describe("normalizePhone", () => {
  it("keeps digits and drops a leading 00 like a + prefix", () => {
    expect(normalizePhone("+967777123456")).toBe("967777123456")
    expect(normalizePhone("00967777123456")).toBe("967777123456")
    expect(normalizePhone("+967 777 123 456")).toBe("967777123456")
    expect(normalizePhone("967-777-123-456")).toBe("967777123456")
  })

  it("treats ONE leading 0 as Yemen (967)", () => {
    expect(normalizePhone("0777123456")).toBe("967777123456")
    expect(normalizePhone("07 77 123 456")).toBe("967777123456")
  })

  it("leaves numbers without a leading 0 untouched", () => {
    expect(normalizePhone("967777123456")).toBe("967777123456")
    expect(normalizePhone("777123456")).toBe("777123456")
  })

  it("answers an empty string for nothing", () => {
    expect(normalizePhone(null)).toBe("")
    expect(normalizePhone(undefined)).toBe("")
    expect(normalizePhone("")).toBe("")
    expect(normalizePhone("not-a-number")).toBe("")
  })
})

describe("phonesMatch", () => {
  it("matches a locally saved 0-number with its +967 form", () => {
    expect(phonesMatch("0777123456", "+967777123456")).toBe(true)
    expect(phonesMatch("+967777123456", "0777123456")).toBe(true)
    expect(phonesMatch("00967777123456", "0777123456")).toBe(true)
  })

  it("still refuses numbers from different countries", () => {
    expect(phonesMatch("0777123456", "+966777123456")).toBe(false)
  })

  it("still refuses different numbers", () => {
    expect(phonesMatch("0777123456", "+967777999999")).toBe(false)
    expect(phonesMatch("0777123456", "+96777712345")).toBe(false)
  })

  it("never matches empty or missing phones", () => {
    expect(phonesMatch(null, null)).toBe(false)
    expect(phonesMatch("", "")).toBe(false)
    expect(phonesMatch("0777123456", null)).toBe(false)
    expect(phonesMatch("", "+967777123456")).toBe(false)
  })
})

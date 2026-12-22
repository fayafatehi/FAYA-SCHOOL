// Webhook engine tests: HMAC-SHA256 signing and subscription event matching.
import { createHmac } from "node:crypto"

import { isSubscribed, signPayload, WEBHOOK_EVENTS } from "@/lib/webhooks"

describe("signPayload", () => {
  const secret = "whsec_test_secret"
  const body = JSON.stringify({ event: "test.ping", data: { id: "abc123" } })
  const ts = "1734840000000"

  it("is deterministic and hex-encoded", () => {
    const sig1 = signPayload(secret, body, ts)
    const sig2 = signPayload(secret, body, ts)
    expect(sig1).toBe(sig2)
    expect(sig1).toMatch(/^[0-9a-f]{64}$/)
  })

  it("matches crypto.createHmac over `${timestamp}.${body}`", () => {
    const expected = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")
    expect(signPayload(secret, body, ts)).toBe(expected)
  })

  it("changes when the secret, body or timestamp changes", () => {
    const base = signPayload(secret, body, ts)
    expect(signPayload("whsec_other", body, ts)).not.toBe(base)
    expect(signPayload(secret, `${body} `, ts)).not.toBe(base)
    expect(signPayload(secret, body, "1734840000001")).not.toBe(base)
  })
})

describe("isSubscribed", () => {
  it("accepts every event for the wildcard", () => {
    expect(isSubscribed(JSON.stringify(["*"]), "invoice.created")).toBe(true)
    expect(isSubscribed(JSON.stringify(["*"]), "payment.recorded")).toBe(true)
    expect(isSubscribed(JSON.stringify(["*"]), "test.ping")).toBe(true)
  })

  it("matches explicit event lists", () => {
    const events = JSON.stringify(["payment.recorded", "invoice.created"])
    expect(isSubscribed(events, "payment.recorded")).toBe(true)
    expect(isSubscribed(events, "invoice.created")).toBe(true)
    expect(isSubscribed(events, "exam.published")).toBe(false)
  })

  it("is safe on malformed JSON", () => {
    expect(isSubscribed("not-json", "test.ping")).toBe(false)
    expect(isSubscribed("", "test.ping")).toBe(false)
    expect(isSubscribed(JSON.stringify({ events: ["*"] }), "test.ping")).toBe(false)
  })
})

describe("WEBHOOK_EVENTS catalog", () => {
  it("contains the documented event names without duplicates", () => {
    expect(WEBHOOK_EVENTS).toContain("invoice.created")
    expect(WEBHOOK_EVENTS).toContain("payment.recorded")
    expect(WEBHOOK_EVENTS).toContain("invoice.overdue")
    expect(WEBHOOK_EVENTS).toContain("announcement.created")
    expect(WEBHOOK_EVENTS).toContain("exam.published")
    expect(WEBHOOK_EVENTS).toContain("student.admitted")
    expect(WEBHOOK_EVENTS).toContain("test.ping")
    expect(new Set(WEBHOOK_EVENTS).size).toBe(WEBHOOK_EVENTS.length)
  })
})

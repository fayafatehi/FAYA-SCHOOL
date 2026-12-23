// Web push (P8-04) pure helper tests: payload building and VAPID key decoding.
// No web-push import: these helpers are dependency-free by design.
import { buildPushPayload, urlBase64ToUint8Array } from "@/lib/push-util"

describe("buildPushPayload", () => {
  it("serializes title, body, url and tag", () => {
    const json = JSON.parse(buildPushPayload({ title: "Grade updated", body: "Term 1 report card is ready", url: "/portal", tag: "broadcast" }))
    expect(json.title).toBe("Grade updated")
    expect(json.body).toBe("Term 1 report card is ready")
    expect(json.url).toBe("/portal")
    expect(json.tag).toBe("broadcast")
  })

  it("omits url and tag when not provided", () => {
    const json = JSON.parse(buildPushPayload({ title: "Hello", body: "World" }))
    expect(json.url).toBeUndefined()
    expect(json.tag).toBeUndefined()
  })

  it("falls back to a default title for blank input", () => {
    const json = JSON.parse(buildPushPayload({ title: "   ", body: "Body only" }))
    expect(json.title).toBe("FAYA School")
    expect(json.body).toBe("Body only")
  })

  it("never throws on non-string fields", () => {
    const json = JSON.parse(buildPushPayload({ title: undefined, body: undefined }))
    expect(json.title).toBe("FAYA School")
    expect(json.body).toBe("")
  })

  it("trims the title and caps body length", () => {
    const long = "x".repeat(1000)
    const json = JSON.parse(buildPushPayload({ title: `  ${"y".repeat(200)}  `, body: long }))
    expect(json.title.length).toBeLessThanOrEqual(120)
    expect(json.body.length).toBeLessThanOrEqual(500)
    expect(json.body.length).toBeGreaterThan(0)
    expect(long.slice(0, 500)).toBe(json.body)
  })
})

describe("urlBase64ToUint8Array", () => {
  // "FAYA" in bytes 0x46 0x41 0x59 0x41 -> base64 "RkFZQQ==", url-safe unchanged.
  it("decodes standard-length base64url input", () => {
    const bytes = urlBase64ToUint8Array("RkFZQQ")
    expect(Array.from(bytes)).toEqual([0x46, 0x41, 0x59, 0x41])
  })

  it("handles base64url alphabets with - and _", () => {
    // 0xFB 0xEF 0xBE -> "++++" standard, "----" url-safe variant.
    const standard = urlBase64ToUint8Array("++++")
    const urlSafe = urlBase64ToUint8Array("----")
    expect(Array.from(urlSafe)).toEqual(Array.from(standard))
    expect(Array.from(urlSafe)).toEqual([0xfb, 0xef, 0xbe])
  })

  it("is tolerant of existing padding and surrounding whitespace", () => {
    expect(Array.from(urlBase64ToUint8Array("RkFZQQ=="))).toEqual([0x46, 0x41, 0x59, 0x41])
    expect(Array.from(urlBase64ToUint8Array("  RkFZQQ  "))).toEqual([0x46, 0x41, 0x59, 0x41])
  })

  it("returns an empty array for empty input", () => {
    expect(urlBase64ToUint8Array("").length).toBe(0)
  })

  it("produces a BufferSource-compatible byte array for a 65-byte VAPID key", () => {
    // A real P-256 applicationServerKey is 65 raw bytes -> 87 base64url chars.
    const key = "B" + "A".repeat(85) + "I"
    const bytes = urlBase64ToUint8Array(key)
    expect(bytes.length).toBe(65)
    expect(bytes[0]).toBe(0x04) // "B" prefix byte of an uncompressed EC point
  })
})

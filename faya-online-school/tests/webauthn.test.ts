import { deriveRp, signChallengeToken, verifyChallengeToken, toBase64, fromBase64, buildAllowCredentials } from "@/lib/webauthn"

// The lib signs challenge JWTs with AUTH_SECRET (min 32 chars) at call time.
process.env.AUTH_SECRET ??= "test-secret-0123456789-0123456789abcdef"

// FUT-03 batch 1: the pure WebAuthn support pieces — rp/origin derivation,
// challenge-token signing, credential serialization. Ceremony verification
// itself runs through @simplewebauthn/server and needs a real browser, so it
// is covered by live checks instead of unit tests.

describe("webauthn support helpers (FUT-03 batch 1)", () => {
  it("derives rpID and origin from the request host header", () => {
    const req = new Request("http://localhost:3000/api/x", { headers: { host: "localhost:3000" } })
    expect(deriveRp(req)).toEqual({ rpID: "localhost", origin: "http://localhost:3000" })
  })

  it("prefers the forwarded proto and host behind a proxy", () => {
    const req = new Request("http://internal/api/x", {
      headers: { host: "school.example:8443", "x-forwarded-proto": "https" },
    })
    expect(deriveRp(req)).toEqual({ rpID: "school.example", origin: "https://school.example:8443" })
  })

  it("handles comma-separated forwarded proto chains", () => {
    const req = new Request("http://internal/api/x", {
      headers: { host: "school.example", "x-forwarded-proto": "https,http" },
    })
    expect(deriveRp(req).origin).toBe("https://school.example")
  })

  it("round-trips challenge tokens and binds the ceremony type", async () => {
    const token = await signChallengeToken({ challenge: "abc123", typ: "webauthn-register", userId: "u1" })
    const ok = await verifyChallengeToken(token, "webauthn-register")
    expect(ok).toMatchObject({ challenge: "abc123", userId: "u1" })
    // Wrong ceremony type → rejected.
    expect(await verifyChallengeToken(token, "webauthn-login")).toBeNull()
  })

  it("rejects tampered tokens", async () => {
    const token = await signChallengeToken({ challenge: "abc123", typ: "webauthn-login" })
    const tampered = token.slice(0, -3) + (token.endsWith("aaa") ? "bbb" : "aaa")
    expect(await verifyChallengeToken(tampered, "webauthn-login")).toBeNull()
  })

  it("round-trips credential public keys through base64", () => {
    const key = new Uint8Array([1, 2, 3, 250, 251, 252])
    expect(fromBase64(toBase64(key))).toEqual(key)
  })

  it("maps stored rows to allowCredentials with optional transports", () => {
    expect(buildAllowCredentials([{ credentialId: "abc", transports: null }])).toEqual([{ id: "abc" }])
    expect(buildAllowCredentials([{ credentialId: "abc", transports: '["internal"]' }])).toEqual([
      { id: "abc", transports: ["internal"] },
    ])
  })
})

// Session token contract (P9-01): sign/verify round trip, tamper rejection,
// audience separation between session and MFA tokens, constants.
process.env.AUTH_SECRET ||= "faya-test-secret-0123456789abcdef0123456789abcdef"

jest.mock("next/headers", () => ({
  cookies: jest.fn(() => ({ get: jest.fn(() => undefined) })),
}))

import { SignJWT } from "jose"
import {
  signSession,
  verifySessionToken,
  signMfaToken,
  verifyMfaToken,
  SESSION_COOKIE,
  MFA_COOKIE,
  SESSION_HOURS,
  MFA_MINUTES,
  type SessionPayload,
} from "@/lib/auth/session"

const payload: SessionPayload = {
  sub: "user-123",
  email: "teacher@faya.school",
  name: "Sara Ahmed",
  locale: "en",
  roles: ["TEACHER"],
  perms: ["grades:read"],
}

describe("session tokens", () => {
  it("round-trips a session payload", async () => {
    const token = await signSession(payload)
    const out = await verifySessionToken(token)
    expect(out).not.toBeNull()
    expect(out!.sub).toBe("user-123")
    expect(out!.roles).toEqual(["TEACHER"])
    expect(out!.perms).toEqual(["grades:read"])
    expect(out!.locale).toBe("en")
  })

  it("rejects a tampered signature", async () => {
    const token = await signSession(payload)
    const parts = token.split(".")
    parts[2] = parts[2].slice(0, -4) + "AAAA"
    expect(await verifySessionToken(parts.join("."))).toBeNull()
  })

  it("rejects a token signed with a different secret", async () => {
    const other = await new SignJWT({ sub: payload.sub })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("8h")
      .sign(new TextEncoder().encode("another-secret-0123456789abcdef0123456789abc"))
    expect(await verifySessionToken(other)).toBeNull()
  })

  it("rejects an expired session token", async () => {
    const expired = await new SignJWT({ ...payload })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("-1h")
      .sign(new TextEncoder().encode(process.env.AUTH_SECRET!))
    expect(await verifySessionToken(expired)).toBeNull()
  })

  it("round-trips an MFA token and rejects a session token in its place", async () => {
    const mfa = await signMfaToken("user-123")
    expect(await verifyMfaToken(mfa)).toBe("user-123")
    const session = await signSession(payload)
    expect(await verifyMfaToken(session)).toBeNull()
  })

  it("keeps the documented constants", () => {
    expect(SESSION_COOKIE).toBe("faya_session")
    expect(MFA_COOKIE).toBe("faya_mfa")
    expect(SESSION_HOURS).toBe(8)
    expect(MFA_MINUTES).toBe(5)
  })
})

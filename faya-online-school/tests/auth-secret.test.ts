import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { SignJWT } from "jose"
import { NextRequest } from "next/server"

import { authSecret, authSecretHelp, authSecretProblem } from "@/lib/auth/secret"
import { signSession, verifySessionToken } from "@/lib/auth/session"
import { docCode } from "@/lib/verify"
import { generateCheckinToken } from "@/lib/qr"
import { register } from "@/instrumentation"
import proxy from "@/proxy"

// The server must not run on a signing key that other people know.

const GOOD = "k3Jx9vQ2pLw8ZtR5mNc7Yb1HsD4fGa6UeVoXiKqTzWrE0yBn"
const SAMPLE = "faya-dev-secret-change-me-0123456789abcdef"
const OLD_FALLBACK = "insecure-fallback-secret-do-not-use-in-prod!"
const BAD = { missing: undefined, empty: "", short: "abc123", sample: SAMPLE, fallback: OLD_FALLBACK, repeated: "a".repeat(40) }
const ROOT = path.resolve(__dirname, "..")

function setSecret(value: string | undefined) {
  if (value === undefined) delete process.env.AUTH_SECRET
  else process.env.AUTH_SECRET = value
}

afterEach(() => {
  jest.restoreAllMocks()
  delete process.env.NEXT_RUNTIME
})

describe.each(Object.entries(BAD))("%s value", (_name, value) => {
  beforeEach(() => setSecret(value))

  it("is refused when the server starts, with a command that fixes it", async () => {
    process.env.NEXT_RUNTIME = "nodejs"
    const exit = jest.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    const log = jest.spyOn(console, "error").mockImplementation(() => undefined)
    await register()
    expect(exit).toHaveBeenCalledWith(1)
    expect(log.mock.calls[0][0]).toContain("RandomNumberGenerator")
    if (value) expect(log.mock.calls[0][0]).not.toContain(value)
  })

  it("signs nothing", async () => {
    expect(() => authSecret()).toThrow(/AUTH_SECRET/)
    expect(() => docCode("RECEIPT", "1")).toThrow(/AUTH_SECRET/)
    expect(() => generateCheckinToken("c", new Date())).toThrow(/AUTH_SECRET/)
    await expect(signSession({ sub: "1", email: "", name: "", locale: "en", roles: [], perms: [] })).rejects.toThrow(/AUTH_SECRET/)
  })
})

it("a private value works and the server starts", async () => {
  setSecret(GOOD)
  process.env.NEXT_RUNTIME = "nodejs"
  const exit = jest.spyOn(process, "exit").mockImplementation((() => undefined) as never)
  await register()
  expect(exit).not.toHaveBeenCalled()
  const token = await signSession({ sub: "1", email: "", name: "", locale: "en", roles: [], perms: [] })
  expect((await verifySessionToken(token))?.sub).toBe("1")
})

it("the page gate accepts no session signed with a published value", async () => {
  const visit = async (key: string) => {
    const token = await new SignJWT({ sub: "1", typ: "session" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(new TextEncoder().encode(key))
    return proxy(new NextRequest("http://localhost/admin", { headers: { cookie: `faya_session=${token}` } }))
  }
  for (const secret of [undefined, "short", SAMPLE]) {
    setSecret(secret)
    for (const key of [OLD_FALLBACK, SAMPLE]) expect((await visit(key)).headers.get("location")).toContain("/login")
  }
  setSecret(GOOD)
  expect((await visit(GOOD)).headers.get("location")).toBeNull()
})

it("the sample settings file holds no usable secret", () => {
  const line = readFileSync(path.join(ROOT, ".env.example"), "utf8").split("\n").find((l) => l.startsWith("AUTH_SECRET="))
  expect(authSecretProblem(line!.slice("AUTH_SECRET=".length))).not.toBeNull()
})

it("a random 48-byte value like the suggested one is accepted", () => {
  const made = execFileSync(process.execPath, ["-e", "process.stdout.write(require('crypto').randomBytes(48).toString('base64'))"], { encoding: "utf8" })
  expect(authSecretProblem(made)).toBeNull()
  expect(authSecretHelp("x")).toContain("openssl rand -base64 48")
})

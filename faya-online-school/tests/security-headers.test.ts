// Phase 9 security tests: baseline response headers from next.config.ts.
// The headers() output is pure data; no server is started.
import nextConfig from "../next.config"

interface HeaderRule {
  key: string
  value: string
}

async function globalHeaders(): Promise<HeaderRule[]> {
  const rules = await nextConfig.headers!()
  // All baseline headers are declared on the catch-all /:path* source.
  const global = rules.find((r) => r.source === "/:path*")
  expect(global).toBeDefined()
  return (global as { headers: HeaderRule[] }).headers
}

describe("security headers (next.config.ts)", () => {
  it("sets X-Frame-Options: DENY", async () => {
    const headers = await globalHeaders()
    expect(headers).toContainEqual({ key: "X-Frame-Options", value: "DENY" })
  })

  it("sets X-Content-Type-Options: nosniff", async () => {
    const headers = await globalHeaders()
    expect(headers).toContainEqual({ key: "X-Content-Type-Options", value: "nosniff" })
  })

  it("sets a strict Referrer-Policy", async () => {
    const headers = await globalHeaders()
    expect(headers).toContainEqual({ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" })
  })

  it("locks down camera, microphone and geolocation via Permissions-Policy on non-portal pages", async () => {
    const headers = await globalHeaders()
    const pp = headers.find((h) => h.key === "Permissions-Policy")
    expect(pp).toBeDefined()
    expect(pp!.value).toContain("camera=()")
    expect(pp!.value).toContain("microphone=()")
    expect(pp!.value).toContain("geolocation=()")
  })

  it("CSP forbids framing via frame-ancestors 'none'", async () => {
    const headers = await globalHeaders()
    const csp = headers.find((h) => h.key === "Content-Security-Policy")
    expect(csp).toBeDefined()
    expect(csp!.value).toContain("frame-ancestors 'none'")
  })

  it("CSP keeps default-src 'self' and form-action/base-uri locked", async () => {
    const headers = await globalHeaders()
    const csp = headers.find((h) => h.key === "Content-Security-Policy")!
    expect(csp.value).toContain("default-src 'self'")
    expect(csp.value).toContain("base-uri 'self'")
    expect(csp.value).toContain("form-action 'self'")
  })

  it("CSP allows Next.js bootstrap (inline scripts, inline styles, data/blob images)", async () => {
    const headers = await globalHeaders()
    const csp = headers.find((h) => h.key === "Content-Security-Policy")!
    expect(csp.value).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'")
    expect(csp.value).toContain("style-src 'self' 'unsafe-inline'")
    expect(csp.value).toContain("img-src 'self' data: blob: https:")
  })

  it("sends HSTS with a two-year max-age and subdomains", async () => {
    const headers = await globalHeaders()
    const hsts = headers.find((h) => h.key === "Strict-Transport-Security")
    expect(hsts).toBeDefined()
    expect(hsts!.value).toBe("max-age=63072000; includeSubDomains")
  })

  it("applies the baseline to every route via a catch-all source", async () => {
    const rules = await nextConfig.headers!()
    expect(rules.some((r) => r.source === "/:path*")).toBe(true)
  })
})

// K6.6: the student portal is the ONLY surface where the microphone is
// allowed (the voice study assistant + the pronunciation coach), and the
// spoken reply plays as blob: media. Every other page stays closed.
it("the student portal allows microphone=(self) and media-src blob:", async () => {
  const rules = await nextConfig.headers!()
  const portal = rules.find((r) => r.source === "/portal")
  expect(portal).toBeDefined()
  const pp = (portal as { headers: HeaderRule[] }).headers.find((h) => h.key === "Permissions-Policy")
  expect(pp!.value).toContain("microphone=(self)")
  expect(pp!.value).not.toContain("microphone=()")
  const csp = (portal as { headers: HeaderRule[] }).headers.find((h) => h.key === "Content-Security-Policy")
  expect(csp!.value).toContain("media-src 'self' blob:")
  // The catch-all still closes every other path:
  const global = (await globalHeaders()).find((h) => h.key === "Permissions-Policy")
  expect(global!.value).toContain("microphone=()")
})

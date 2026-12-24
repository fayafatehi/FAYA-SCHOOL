// API envelope + list-parameter contract (P9-01 / P9-03 unit half).
jest.mock("next/headers", () => ({
  cookies: jest.fn(() => ({ get: jest.fn(() => undefined) })),
}))
jest.mock("@/lib/prisma", () => ({ db: {} }))

import { ok, fail, handle, parseListParams, listMeta } from "@/lib/api"

describe("parseListParams", () => {
  it("applies defaults", () => {
    const p = parseListParams(new URL("https://x.example/api"))
    expect(p).toEqual({ page: 1, pageSize: 10, skip: 0, take: 10, search: "", sortDir: "desc" })
  })

  it("honors explicit page/pageSize", () => {
    const p = parseListParams(new URL("https://x.example/api?page=3&pageSize=25&sortDir=asc&search= omar "))
    expect(p.page).toBe(3)
    expect(p.pageSize).toBe(25)
    expect(p.skip).toBe(50)
    expect(p.take).toBe(25)
    expect(p.search).toBe("omar")
    expect(p.sortDir).toBe("asc")
  })

  it("clamps page to >= 1 and pageSize to 1..100", () => {
    expect(parseListParams(new URL("https://x/api?page=0")).page).toBe(1)
    expect(parseListParams(new URL("https://x/api?page=-5")).page).toBe(1)
    expect(parseListParams(new URL("https://x/api?page=abc")).page).toBe(1)
    // pageSize=0 is falsy in the impl, so it falls back to the default (10)
    expect(parseListParams(new URL("https://x/api?pageSize=0")).pageSize).toBe(10)
    expect(parseListParams(new URL("https://x/api?pageSize=9999")).pageSize).toBe(100)
    expect(parseListParams(new URL("https://x/api?pageSize=abc"), 30).pageSize).toBe(30)
  })
})

describe("listMeta", () => {
  it("computes pages and never goes below 1", () => {
    expect(listMeta(45, { page: 2, pageSize: 10 })).toEqual({ total: 45, page: 2, pageSize: 10, pages: 5 })
    expect(listMeta(0, { page: 1, pageSize: 10 }).pages).toBe(1)
  })
})

describe("envelope", () => {
  it("ok() wraps data and status", async () => {
    const res = ok({ a: 1 })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, data: { a: 1 } })
    expect(ok(null, 201).status).toBe(201)
  })

  it("fail() wraps code/message and honors status", async () => {
    const res = fail("VALIDATION_ERROR", "bad input", 422, { field: "email" })
    expect(res.status).toBe(422)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error.code).toBe("VALIDATION_ERROR")
    expect(body.error.message).toBe("bad input")
    expect(body.error.details).toEqual({ field: "email" })
  })
})

describe("handle", () => {
  it("says that the system is busy when the database could not keep up", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => undefined)
    for (const code of ["P1008", "P2024", "P2028", "P2034"]) {
      const res = await handle(async () => { throw Object.assign(new Error("busy"), { code }) })
      expect([res.status, (await res.json()).error.code]).toEqual([503, "BUSY"])
    }
    log.mockRestore()
  })
})

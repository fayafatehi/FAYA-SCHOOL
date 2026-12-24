import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { NextRequest } from "next/server"

import * as content from "@/lib/site/content"
import { SITE_PAGES, sitePath, type Text } from "@/lib/site/content"
import proxy from "@/proxy"

const APP = path.resolve(__dirname, "../src/app")

function texts(value: unknown): Text[] {
  if (value === null || typeof value !== "object") return []
  if ("en" in value && "ar" in value) return [value as Text]
  return Object.values(value).flatMap(texts)
}

const all = texts({ ...content })

describe("public website", () => {
  it.each(SITE_PAGES.map((p) => [p]))("%s has its own page, marked as a draft for search engines", (page) => {
    const file = path.join(APP, page === "home" ? "" : page, "page.tsx")
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, "utf8")).toContain(`siteMetadata("${page}")`)
    expect(readFileSync(path.resolve(APP, "../lib/site/metadata.ts"), "utf8")).toContain("robots: { index: false }")
  })

  it.each([...SITE_PAGES.map(sitePath), "/apply", "/login"])("%s opens without signing in", async (url) => {
    const res = await proxy(new NextRequest(new URL(url, "http://localhost:3000")))
    expect(res.headers.get("location")).toBeNull()
  })

  it.each(["/admin", "/admin/students", "/portal", "/portal/pay"])("%s still asks for a sign-in", async (url) => {
    const res = await proxy(new NextRequest(new URL(url, "http://localhost:3000")))
    expect(res.headers.get("location")).toContain("/login?next=")
  })

  it("has every sentence in both languages", () => {
    expect(all.length).toBeGreaterThan(150)
    expect(all.filter((t) => !t.en.trim() || !t.ar.trim())).toEqual([])
  })

  it("keeps the details the school has not supplied as marked gaps", () => {
    const { DETAILS, ADMISSIONS, CONTACT, CLASSES, SAFETY } = content
    expect(Object.values(DETAILS).every((t) => t.gap)).toBe(true)
    expect(ADMISSIONS.facts.every((f) => f.value.gap)).toBe(true)
    expect([CONTACT.hours, CLASSES.recordingPolicy, SAFETY.concernContact].every((t) => t.gap)).toBe(true)
  })

  it("says the same about applications on every page that mentions them", () => {
    for (const file of ["page.tsx", "admissions/page.tsx", "apply/page.tsx"]) {
      const source = readFileSync(path.join(APP, file), "utf8")
      expect(source).toMatch(/!APPLICATIONS_OPEN &&/)
      expect(source).toContain("NOT_OPEN.title")
    }
    // Only NOT_OPEN may say it, so changing the switch changes every page.
    expect(all.filter((t) => /not open/i.test(t.en))).toEqual([content.NOT_OPEN.title])
  })
})

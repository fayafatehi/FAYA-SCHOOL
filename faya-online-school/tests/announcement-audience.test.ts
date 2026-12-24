import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { createTestDatabase, headersMock, jsonRequest, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { ANNOUNCEMENT_AUDIENCES, listVisibleAnnouncements } from "@/lib/announcements"
import { db } from "@/lib/prisma"
import { GET } from "@/app/api/v1/announcements/route"

jest.setTimeout(60_000)

const SRC = path.resolve(__dirname, "../src")
const hour = 3_600_000

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "A", nameAr: "A", code: "A" } })
  for (const audience of ANNOUNCEMENT_AUDIENCES) {
    for (const [when, offset] of [["now", -hour], ["future", hour]] as const) {
      const title = `${audience} ${when}`
      // Pinned, so a notice that slips through would come first.
      await db.announcement.create({
        data: { schoolId: school.id, title, titleAr: title, body: title, bodyAr: title, audience, pinned: audience !== "ALL", publishAt: new Date(Date.now() + offset) },
      })
    }
  }
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

async function titlesFromApi(role: string): Promise<string[]> {
  await signInAs(role)
  const res = await GET(jsonRequest("/api/v1/announcements"))
  expect(res.status).toBe(200)
  return (await res.json()).data.map((a: { title: string }) => a.title).sort()
}

describe("public home page", () => {
  it("shows notices for everyone, already published, and nothing else", async () => {
    const titles = (await listVisibleAnnouncements(null, 50)).map((a) => a.title)
    expect(titles).toEqual(["ALL now"])
  })

  it("asks for the visitor's list", () => {
    expect(readFileSync(path.join(SRC, "app/page.tsx"), "utf8")).toContain("listVisibleAnnouncements(null,")
  })
})

describe("announcements by role", () => {
  it.each([
    ["STUDENT", ["ALL now", "STUDENTS now"]],
    ["PARENT", ["ALL now", "PARENTS now"]],
    ["TEACHER", ["ALL now", "STAFF now", "TEACHERS now"]],
    ["HR_MANAGER", ["ALL now", "STAFF now"]],
    ["LIBRARIAN", ["ALL now", "STAFF now"]],
  ])("%s sees only their own", async (role, expected) => {
    expect(await titlesFromApi(role)).toEqual(expected)
  })

  it.each(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL"])("%s manages announcements, so sees all of them", async (role) => {
    expect(await titlesFromApi(role)).toHaveLength(ANNOUNCEMENT_AUDIENCES.length * 2)
  })

  it("needs a sign-in", async () => {
    signOut()
    expect((await GET(jsonRequest("/api/v1/announcements"))).status).toBe(401)
  })

})

describe("one rule for every list", () => {
  it("no page or route reads announcements on its own", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f))
    const direct = files.filter((f) => /\.announcement\.(findMany|findFirst|groupBy)/.test(readFileSync(path.join(SRC, f), "utf8")))
    expect(direct).toEqual([path.join("lib", "announcements.ts")])
  })
})

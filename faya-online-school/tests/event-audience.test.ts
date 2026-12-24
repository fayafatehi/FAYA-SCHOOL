import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { createTestDatabase, headersMock, jsonRequest, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { GET as feed } from "@/app/api/v1/calendar/feed.ics/route"
import { GET as list } from "@/app/api/v1/events/route"
import { GET as reminderCounts } from "@/app/api/v1/reminders/route"
import { eventAudienceWhere } from "@/lib/events"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

const SRC = path.resolve(__dirname, "../src")
const EVENTS = ["ALL", "TEACHERS", "STUDENTS", "PARENTS", null]

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "A", nameAr: "A", code: "A" } })
  for (const audience of EVENTS) {
    await db.event.create({
      data: { schoolId: school.id, title: `for ${audience ?? "unset"}`, audience, startAt: new Date(Date.now() + 36 * 3_600_000) },
    })
  }
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const everyone = ["for ALL", "for unset"]
const byRole: [string, string[]][] = [
  ["STUDENT", ["for ALL", "for STUDENTS", "for unset"]],
  ["PARENT", ["for ALL", "for PARENTS", "for unset"]],
  ["TEACHER", ["for ALL", "for TEACHERS", "for unset"]],
  ["SCHOOL_ADMIN", ["for ALL", "for PARENTS", "for STUDENTS", "for TEACHERS", "for unset"]],
]

describe("calendar events by audience", () => {
  it("a visitor gets only events for everyone, and the home page asks for that list", async () => {
    const titles = (await db.event.findMany({ where: eventAudienceWhere(null) })).map((e) => e.title).sort()
    expect(titles).toEqual(everyone)
    expect(readFileSync(path.join(SRC, "app/page.tsx"), "utf8")).toContain("eventAudienceWhere(null)")
  })

  it.each(byRole)("%s: the calendar list", async (role, expected) => {
    await signInAs(role)
    const res = await list(jsonRequest("/api/v1/events?upcoming=1"))
    expect(res.status).toBe(200)
    expect((await res.json()).data.map((e: { title: string }) => e.title).sort()).toEqual(expected)
  })

  it.each(byRole)("%s: the calendar feed", async (role, expected) => {
    const id = await signInAs(role)
    await db.user.update({ where: { id }, data: { calendarToken: `token-${role}` } })
    const text = await (await feed(jsonRequest(`/api/v1/calendar/feed.ics?token=token-${role}`))).text()
    expect([...text.matchAll(/SUMMARY:(for \w+)/g)].map((m) => m[1]).sort()).toEqual(expected)
  })

  it("event reminders to parents cover events for everyone and for parents", async () => {
    await db.guardian.create({ data: { fullName: "Parent", phone: "1" } })
    await signInAs("SCHOOL_ADMIN")
    const res = await reminderCounts(jsonRequest("/api/v1/reminders?daysAhead=7"))
    expect(res.status).toBe(200)
    const { kinds } = (await res.json()).data
    expect(kinds.find((k: { kind: string }) => k.kind === "EVENTS").targets).toBe(3)
  })

  it("no page or route reads events without the rule", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f))
    for (const file of files) {
      const source = readFileSync(path.join(SRC, file), "utf8")
      const reads = source.match(/db\.event\.findMany\(\{\s*where: .*/g) ?? []
      expect((source.match(/\.event\.(findMany|findFirst|groupBy)/g) ?? []).length).toBe(reads.length)
      for (const read of reads) expect(`${file}: ${read}`).toMatch(/eventAudienceWhere\(|eventsForAudiences\(\["ALL", "PARENTS"\]\)/)
    }
  })
})

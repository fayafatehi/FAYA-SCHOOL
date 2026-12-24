import { execFileSync } from "node:child_process"
import path from "node:path"
import { createTestDatabase, headersMock, removeTestDatabase, signInAs, TEST_DATABASE_URL } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call, createSchool, type TestSchool } from "./helpers/school"
import { db } from "@/lib/prisma"
import { isGuessableRoom, newJitsiRoomUrl } from "@/lib/live"
import { POST as createClass } from "@/app/api/v1/sessions/route"
import { DELETE as deleteClass, PATCH as updateClass } from "@/app/api/v1/sessions/[id]/route"

// A room name nobody can guess, and only the course's teacher or an admin changes a class.

jest.setTimeout(60_000)

const ROOM = /^https:\/\/meet\.jit\.si\/faya-[a-z2-7]{32}$/
const ROOT = path.resolve(__dirname, "..")
let s: TestSchool

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const create = (body: object = {}) =>
  call(createClass, "/x", { method: "POST", body: { courseId: s.courseId, title: "Maths Revision", provider: "JITSI", scheduledAt: "2027-01-05T08:00:00Z", ...body } })
const patch = (id: string, body: object) => call(updateClass, "/x", { method: "PATCH", body, params: { id } })
const remove = (id: string) => call(deleteClass, "/x", { method: "DELETE", params: { id } })
const linkOf = async (id: string) => (await db.liveSession.findUniqueOrThrow({ where: { id } })).joinUrl

it("makes a different long random room each time", () => {
  const rooms = new Set(Array.from({ length: 200 }, newJitsiRoomUrl))
  expect(rooms.size).toBe(200)
  for (const room of rooms) expect(room).toMatch(ROOM)
})

it("never uses the title, in English or Arabic", async () => {
  await signInAs("TEACHER", s.teacherA.userId)
  const links = []
  for (const title of ["Maths Revision", "Maths Revision", "مراجعة الرياضيات"]) links.push(await linkOf((await create({ title })).data.id))
  for (const link of links) expect(link).toMatch(ROOM)
  expect(new Set(links).size).toBe(3)
})

it("replaces a guessable public room, and keeps other links", async () => {
  await signInAs("TEACHER", s.teacherA.userId)
  const id = (await create({ joinUrl: "https://meet.jit.si/faya-maths-revision" })).data.id
  const room = await linkOf(id)
  expect(room).toMatch(ROOM)
  await patch(id, { title: "New title", joinUrl: room })
  expect(await linkOf(id)).toBe(room)
  await patch(id, { joinUrl: null })
  expect(await linkOf(id)).toMatch(ROOM)
  const zoom = "https://zoom.us/j/123?pwd=abc"
  expect(await linkOf((await create({ provider: "ZOOM", joinUrl: zoom })).data.id)).toBe(zoom)
  expect((await create({ provider: "ZOOM" })).status).toBe(422)
})

it("another teacher cannot schedule, change or cancel the class", async () => {
  await signInAs("TEACHER", s.teacherA.userId)
  const id = (await create()).data.id
  const before = await db.liveSession.findUniqueOrThrow({ where: { id } })
  await signInAs("TEACHER", s.teacherB.userId)
  expect((await create()).status).toBe(403)
  expect((await patch(id, { status: "CANCELLED" })).status).toBe(403)
  expect((await patch(id, { joinUrl: "https://example.com/other" })).status).toBe(403)
  expect((await remove(id)).status).toBe(403)
  expect(await db.liveSession.findUniqueOrThrow({ where: { id } })).toEqual(before)

  await signInAs("TEACHER", s.teacherA.userId)
  expect((await patch(id, { status: "CANCELLED" })).status).toBe(200)
  await signInAs("PRINCIPAL")
  expect((await patch(id, { status: "SCHEDULED" })).status).toBe(200)
  expect((await remove(id)).status).toBe(200)
})

it("the one-time update renames open guessable rooms only", async () => {
  await db.liveSession.deleteMany()
  const row = (title: string, status: string, joinUrl: string) =>
    db.liveSession.create({ data: { schoolId: s.schoolId, courseId: s.courseId, title, status, joinUrl, scheduledAt: new Date() } })
  const strong = newJitsiRoomUrl()
  await Promise.all([
    row("old", "SCHEDULED", "https://meet.jit.si/faya-maths-revision"),
    row("arabic", "LIVE", "https://meet.jit.si/faya-"),
    row("strong", "SCHEDULED", strong),
    row("zoom", "SCHEDULED", "https://zoom.us/j/1"),
    row("ended", "ENDED", "https://meet.jit.si/faya-past-1"),
  ])
  const before = await db.liveSession.findMany({ orderBy: { id: "asc" } })
  const run = () =>
    execFileSync(process.execPath, [path.join(ROOT, "node_modules/tsx/dist/cli.mjs"), "prisma/changes/2026-12-24-live-class-rooms.ts"], {
      cwd: ROOT, encoding: "utf8", env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    })
  expect(run()).toContain("2 of 4 open classes got a new room")
  expect(run()).toContain("0 of 4")
  const after = await db.liveSession.findMany({ orderBy: { id: "asc" } })
  expect(after.map(({ joinUrl: _, ...rest }) => rest)).toEqual(before.map(({ joinUrl: _, ...rest }) => rest))
  const link = (title: string) => after.find((r) => r.title === title)!.joinUrl
  expect(link("old")).toMatch(ROOM)
  expect(link("arabic")).toMatch(ROOM)
  expect(link("strong")).toBe(strong)
  expect(link("zoom")).toBe("https://zoom.us/j/1")
  expect(isGuessableRoom(link("ended"))).toBe(true)
})

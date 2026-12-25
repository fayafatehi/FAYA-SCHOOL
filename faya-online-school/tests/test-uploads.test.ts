// The tests must never touch the uploads of the computer they run on: two
// suites once deleted every portfolio file in .data/uploads.
import os from "node:os"
import path from "node:path"
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs"

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { createSchool } from "./helpers/school"
import { POST } from "@/app/api/v1/students/[id]/portfolio/route"

jest.setTimeout(60_000)

const REAL_UPLOADS = path.resolve(__dirname, "../.data/uploads")

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("an upload in a test lands in the throwaway folder, not in the real uploads", async () => {
  createTestDatabase()
  const s = await createSchool()
  await signInAs("STUDENT", s.own.studentUserId)
  const form = new FormData()
  form.set("title", "Work")
  form.set("date", "2026-12-01")
  form.set("file", new File(["x"], "work.txt"))
  const res = await POST(new Request("http://localhost/x", { method: "POST", body: form }), { params: Promise.resolve({ id: s.own.studentId }) })
  expect(res.status).toBe(201)

  const { fileUrl } = await db.portfolioItem.findFirstOrThrow({ where: { title: "Work" } })
  expect(realpathSync(fileUrl!).startsWith(realpathSync(os.tmpdir()))).toBe(true)
  expect(existsSync(path.join(REAL_UPLOADS, path.basename(fileUrl!)))).toBe(false)
  expect(existsSync(s.own.portfolioFile)).toBe(true)
  expect(s.own.portfolioFile.startsWith(REAL_UPLOADS)).toBe(false)
})

it("no test works on the uploads without the throwaway folder", () => {
  const tests = readdirSync(__dirname).filter((f) => f.endsWith(".test.ts"))
  const careless = tests.filter((f) => {
    const text = readFileSync(path.join(__dirname, f), "utf8")
    return /["']\.data["']|\.data\/uploads/.test(text) && !text.includes("helpers/test-db")
  })
  expect(careless).toEqual([])
})

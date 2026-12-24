import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

const ADDED = [/ {2}\/\/\/ Nobody can start or save[\s\S]*?closesAt {4}DateTime\?\n/, / {2}\/\/\/ How many times one student[\s\S]*?maxAttempts Int {6}@default\(1\)\n/]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the two columns and keeps every exam", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  expect(remainingDifference()).toContain("maxAttempts")
  const now = "2026-12-01T00:00:00.000Z"
  for (const sql of [
    `INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`,
    `INSERT INTO "AcademicYear" ("id","schoolId","name","nameAr","startDate","endDate") VALUES ('y','s','Y','Y','${now}','${now}')`,
    `INSERT INTO "Term" ("id","academicYearId","name","nameAr","startDate","endDate") VALUES ('t','y','T','T','${now}','${now}')`,
    `INSERT INTO "GradeLevel" ("id","schoolId","name","nameAr","level") VALUES ('g','s','G','G',1)`,
    `INSERT INTO "ClassRoom" ("id","schoolId","academicYearId","gradeLevelId","name","nameAr") VALUES ('c','s','y','g','1A','1A')`,
    `INSERT INTO "Subject" ("id","schoolId","code","name","nameAr") VALUES ('m','s','M','M','M')`,
    `INSERT INTO "Exam" ("id","schoolId","termId","classRoomId","subjectId","title","examDate","status") VALUES ('e','s','t','c','m','Old exam','${now}','PUBLISHED')`,
  ]) await db.$executeRawUnsafe(sql)

  runChange("2026-12-24-exam-limits.sqlite.sql")
  expect(remainingDifference()).toBe("")
  expect(await db.exam.findMany()).toEqual([expect.objectContaining({ id: "e", title: "Old exam", status: "PUBLISHED", closesAt: null, maxAttempts: 1 })])
  prismaCli("db", "push", "--skip-generate") // nothing left to change, so nothing is lost
  expect(await db.exam.count()).toBe(1)
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2026-12-24-exam-limits.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// R2 adds the `lines` column to ReportCardVersion. The change file must work
// on a database that has the task-5 table (with rows in it) and land the
// schema exactly where prisma/schema.prisma now stands.
const ADDED = [/ {2}lines +String\?\n/]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the lines column and keeps every existing version row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  // An old database: school -> year -> term -> student -> card -> version,
  // with one task-5 version row that has no lines.
  for (const sql of [
    `INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`,
    `INSERT INTO "AcademicYear" ("id","schoolId","name","nameAr","startDate","endDate") VALUES ('y','s','Y','Y','${now}','${now}')`,
    `INSERT INTO "Term" ("id","academicYearId","name","nameAr","startDate","endDate") VALUES ('t','y','T','T','${now}','${now}')`,
    `INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('c','s','1','C','MALE','${now}','${now}')`,
    `INSERT INTO "ReportCard" ("id","termId","studentId","totalScore","average","rank","comment","publishedAt") VALUES ('card','t','c',80,80,1,'Old','${now}')`,
    `INSERT INTO "ReportCardVersion" ("id","cardId","version","reason","totalScore","average","rank","comment","publishedAt","createdById","createdAt") VALUES ('v1','card',1,'First publication',80,80,1,'Old','${now}',NULL,'${now}')`,
  ]) await db.$executeRawUnsafe(sql)

  runChange("2026-12-24-report-card-version-lines.sqlite.sql")
  expect(remainingDifference()).toBe("")
  // The old row survived with all its data.
  expect(await db.reportCardVersion.count()).toBe(1)
  const row = await db.reportCardVersion.findUnique({ where: { id: "v1" } })
  expect(row).toEqual(expect.objectContaining({ version: 1, average: 80, comment: "Old", lines: null }))
  // A reader can snapshot lines into the new column.
  await db.reportCardVersion.update({ where: { id: "v1" }, data: { lines: JSON.stringify([{ average: 80 }]) } })
  expect((await db.reportCardVersion.findUnique({ where: { id: "v1" } }))?.lines).toBe(JSON.stringify([{ average: 80 }]))
  prismaCli("db", "push", "--skip-generate")
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2026-12-24-report-card-version-lines.postgresql.sql")).toEqual(
    postgresStatements(schemaWithout(ADDED, "postgresql"))
  )
})

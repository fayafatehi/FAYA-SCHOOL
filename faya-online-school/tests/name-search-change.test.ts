import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// T1: the name columns as exact schema fragments — the Arabic parts on
// Student and AdmissionApplication, searchName on the five people models.
const ADDED = [
  / {2}\/\/ T1: the Arabic name in parts, when the school keeps them apart\.[\s\S]*?searchName         String    @default\(""\)\n/,
  / {2}\/\/ T1: folded names for the search \(see src\/lib\/name-search\.ts\)\.\n {2}searchName   String    @default\(""\)\n/,
  / {2}\/\/ T1: folded names for the search \(see src\/lib\/name-search\.ts\)\.\n {2}searchName     String    @default\(""\)\n/,
  // Employee and User carry the SAME fragment — schemaWithout strips the
  // first occurrence per part, so this one is listed twice.
  / {2}\/\/ T1: folded names for the search \(see src\/lib\/name-search\.ts\)\.\n {2}searchName     String    @default\(""\)\n/,
  / {2}\/\/ T1: the Arabic name in parts \(see Student\) — carried over at enrolment\.[\s\S]*?searchName         String    @default\(""\)\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the columns and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','r@x.y','x','Old Name','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","fullNameAr","gender","dateOfBirth","updatedAt") VALUES ('st','s','FAYA-STU-0001','Old Name','اسم قديم','MALE','2015-01-01T00:00:00.000Z','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Guardian" ("id","fullName","relationship","phone") VALUES ('g','Guardian Name','FATHER','+967700000000')`)

  runChange("2027-01-02-name-parts-searchName.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  expect(remainingDifference()).toBe("")
  // The old rows keep their names; the new columns start at their defaults
  // (empty parts, empty searchName — the tsx backfill fills it).
  const student = await db.student.findUniqueOrThrow({ where: { id: "st" } })
  expect(student).toEqual(expect.objectContaining({ fullNameAr: "اسم قديم", firstNameAr: null, searchName: "" }))
  expect(await db.user.findUniqueOrThrow({ where: { id: "u" } })).toEqual(expect.objectContaining({ fullName: "Old Name", searchName: "" }))
  // The columns take data through the client.
  await db.student.update({ where: { id: "st" }, data: { searchName: "اسم قديم" } })
  expect((await db.student.findUniqueOrThrow({ where: { id: "st" } })).searchName).toBe("اسم قديم")
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2027-01-02-name-parts-searchName.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

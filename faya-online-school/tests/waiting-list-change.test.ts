import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// T2: the waitingSince column as an exact schema fragment.
const ADDED = [
  / {2}\/\/ T2: the waiting list — when the grade has no free seat, the application\n {2}\/\/ waits \(قائمة الانتظار\); waitingSince orders it\.\n {2}waitingSince DateTime\?\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the column and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "AdmissionApplication" ("id","schoolId","applicationNo","fullName","gender","dateOfBirth","status","parentName","parentPhone","updatedAt") VALUES ('a1','s','FAYA-ADM-0001','Child','MALE','2015-01-01T00:00:00.000Z','NEW','Parent','+967700000000','2026-12-01T00:00:00.000Z')`)

  runChange("2027-01-02-waiting-list.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  expect(remainingDifference()).toBe("")
  expect(await db.admissionApplication.findUniqueOrThrow({ where: { id: "a1" } })).toEqual(expect.objectContaining({ status: "NEW", waitingSince: null }))
  await db.admissionApplication.update({ where: { id: "a1" }, data: { status: "WAITING", waitingSince: new Date(now) } })
  expect((await db.admissionApplication.findUniqueOrThrow({ where: { id: "a1" } })).waitingSince).not.toBeNull()
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2027-01-02-waiting-list.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

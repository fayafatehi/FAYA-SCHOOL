import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// T3: the ImportJob/ImportItem tables as exact schema fragments.
const ADDED = [
  /\/\/ T3: an import run\.[\s\S]*?@@index\(\[kind\]\)\n\}\n\n/,
  /\/\/ One record an import made[\s\S]*?@@index\(\[model, recordId\]\)\n\}\n\n/,
  / {2}importJobs         ImportJob\[\]\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the two tables and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','r@x.y','x','R','${now}')`)

  runChange("2027-01-02-import-jobs.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  expect(remainingDifference()).toBe("")
  // The job takes rows: no names in the job, only counts; the items carry
  // model + record id + hash.
  const job = await db.importJob.create({ data: { schoolId: "s", importNo: "IMP-2026-0001", kind: "classes", counts: JSON.stringify({ new: 2, exists: 0, faults: 0 }), status: "DONE", createdById: "u" } })
  await db.importItem.create({ data: { jobId: job.id, model: "ClassRoom", recordId: "cls1", hash: "abc" } })
  const withItems = await db.importJob.findUniqueOrThrow({ where: { id: job.id }, include: { items: true } })
  expect(withItems.items).toHaveLength(1)
  expect(withItems.items[0].hash).toBe("abc")
  expect(JSON.parse(withItems.counts)).toEqual({ new: 2, exists: 0, faults: 0 })
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2027-01-02-import-jobs.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

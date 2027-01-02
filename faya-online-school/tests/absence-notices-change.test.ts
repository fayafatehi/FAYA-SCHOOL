import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatementsBetween, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// The K4 additions: the Student relation line and the AbsenceNotice model
// at the end of the file (the last section — the "before" schema strips
// exactly these, and the as-of schema is the full one).
const ADDED = [
  / {2}absenceNotices       AbsenceNotice\[\]\n/,
  /\/\/ -{10,}\n\/\/ K4 \(plan v3\): absence messages[\s\S]*$/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the table and keeps the family linked", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','g@x.y','x','G','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('c','s','1','C','MALE','${now}','${now}')`)

  runChange("2026-12-31-absence-notices.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")
  // Later sections may exist in the schema now — after the push the database
  // is fully in sync again.
  expect(remainingDifference()).toBe("")

  const notice = await db.absenceNotice.create({
    data: { schoolId: "s", studentId: "c", guardianId: "g0", guardianUserId: "u", date: new Date(now), kind: "NOTICE", channel: "IN_APP", status: "SENT" },
  })
  // The unique key is the dedupe: the same child+guardian+day cannot repeat.
  await expect(
    db.absenceNotice.create({ data: { schoolId: "s", studentId: "c", guardianId: "g0", guardianUserId: "u", date: new Date(now), kind: "NOTICE", channel: "IN_APP" } }),
  ).rejects.toThrow()
  expect(await db.absenceNotice.count()).toBe(1)
  // Deleting the student keeps the notice with the link emptied.
  await db.student.delete({ where: { id: "c" } })
  expect((await db.absenceNotice.findUniqueOrThrow({ where: { id: notice.id } })).studentId).toBeNull()
})

it("the PostgreSQL file says what Prisma would do", () => {
  const before = schemaWithout(ADDED, "postgresql")
  // The as-of-K4 schema: today's schema WITHOUT the later changes (U2 added
  // AbsenceNotice.deliveryId — strip it, so this diff spans exactly K4).
  const asOfK4 = schemaWithout([/ {2}deliveryId\s+String\?\s+\/\/ U2: the outbox row that carries the message\n/], "postgresql")
  expect(changeStatements("2026-12-31-absence-notices.postgresql.sql")).toEqual(postgresStatementsBetween(before, asOfK4))
})

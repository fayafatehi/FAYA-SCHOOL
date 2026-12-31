import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// The K2 additions as exact schema fragments: the two models at the end of
// the file.
const ADDED = [
  /\/\/ -{10,}\n\/\/ K2 \(plan v3\): consents[\s\S]*$/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the two tables and keeps the school and family", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','p@x.y','x','P','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Guardian" ("id","userId","fullName","phone") VALUES ('g','u','P','1')`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('c','s','1','C','MALE','${now}','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "StudentGuardian" ("id","studentId","guardianId") VALUES ('l','c','g')`)

  runChange("2026-12-31-consents.sqlite.sql")
  expect(remainingDifference()).toBe("")

  prismaCli("db", "push", "--skip-generate")
  const text = await db.consentText.create({ data: { schoolId: "s", kind: "WHATSAPP", version: 2, textEn: "New text", textAr: "نص جديد" } })
  const answer = await db.consentAnswer.create({
    data: { schoolId: "s", kind: "WHATSAPP", subjectKind: "GUARDIAN", guardianId: "g", guardianUserId: "u", value: "YES", textVersion: 2 },
  })
  expect(await db.consentAnswer.findUnique({ where: { id: answer.id } })).not.toBeNull()
  expect(await db.consentText.findUnique({ where: { id: text.id } })).not.toBeNull()
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2026-12-31-consents.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// The K1 additions, as exact schema fragments: the two School columns with
// their comment, the User relation, the Student relation, and the two models
// at the end of the file.
const ADDED = [
  /\/\/ K1: the school names the welfare officer and one backup on the Settings\n  \/\/ page\.[\s\S]*?welfareBackupUserId  String\?\n/,
  / {2}reportedConcerns     ConcernReport\[\][^\n]*\n/,
  / {2}concernReports     ConcernReport\[\]\n/, // School
  / {2}concernReports       ConcernReport\[\]\n/, // Student
  /\/\/ -{10,}\n\/\/ K1 \(plan v3\): concern reporting[\s\S]*?@@index\(\[reportId, createdAt\]\)\n\}\n\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the columns and the tables and keeps the school", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','w@x.y','x','W','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('c','s','1','C','MALE','${now}','${now}')`)

  runChange("2026-12-31-concerns.sqlite.sql")
  expect(remainingDifference()).toBe("")

  prismaCli("db", "push", "--skip-generate")
  // The naming works through the client, a report and a note write cleanly,
  // and deleting the student keeps the report with the link emptied.
  await db.school.update({ where: { id: "s" }, data: { welfareOfficerUserId: "u" } })
  const report = await db.concernReport.create({
    data: { schoolId: "s", referenceNo: 1, reporterUserId: "u", reporterRole: "PARENT", aboutKind: "CHILD", studentId: "c", category: "BULLYING", body: "Migration test concern." },
  })
  const note = await db.concernNote.create({ data: { reportId: report.id, authorId: "u", authorName: "W", body: "Migration note." } })
  await db.student.delete({ where: { id: "c" } })
  expect((await db.concernReport.findUniqueOrThrow({ where: { id: report.id } })).studentId).toBeNull()
  expect(await db.concernNote.findUnique({ where: { id: note.id } })).not.toBeNull()
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2026-12-31-concerns.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

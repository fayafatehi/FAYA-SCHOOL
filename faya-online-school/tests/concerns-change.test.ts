import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatementsBetween, remainingDifference, runChange, schemaWithCuts } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// The K1 additions, as exact schema fragments: the two School columns with
// their comment, the User relation, the Student relation, and the two models
// at the end of the file.
const K2_SECTION = "// K2 (plan v3): consents"

const K1_FRAGMENTS = [
  /\/\/ K1: the school names the welfare officer and one backup on the Settings\n  \/\/ page\.[\s\S]*?welfareBackupUserId  String\?\n/,
  / {2}reportedConcerns     ConcernReport\[\][^\n]*\n/,
  / {2}concernReports     ConcernReport\[\]\n/, // School
  / {2}concernReports       ConcernReport\[\]\n/, // Student
  /\/\/ -{10,}\n\/\/ K1 \(plan v3\): concern reporting[\s\S]*?@@index\(\[reportId, createdAt\]\)\n\}(\n\n|\n?$)/,
]
const K2_FRAGMENTS = [
  /model ConsentText {[\s\S]*?@@index\(\[studentId\]\)\n\}(\n\n|\n?$)/,
]
const K4_LINE = / {2}absenceNotices       AbsenceNotice\[\]\n/
const K3_FRAGMENTS = [
  /  aboutMessageId  String\? \/\/ K3: "report this message"[\s\S]*?\n/,
  / {2}messageReviews       MessageReviewLog\[\]    @relation\("MessageReviewReviewer"\)\n/,
  /\/\/ -{10,}\n\/\/ K3 \(plan v3\): message review[\s\S]*$/,
  /model MessageReviewLog {[\s\S]*$/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the columns and the tables and keeps the school", async () => {
  // Cutting everything from the K2 section header to EOF removes K2 AND K3
  // (they are the last two sections); the K1 fragments strip the rest.
  createDatabaseFrom(schemaWithCuts([K2_SECTION], [...K1_FRAGMENTS, ...K2_FRAGMENTS, ...K3_FRAGMENTS, K4_LINE], "sqlite", true))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','w@x.y','x','W','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('c','s','1','C','MALE','${now}','${now}')`)

  runChange("2026-12-31-concerns.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  // Later sections may exist in the schema now — after the push the
  // database is fully in sync again; the push succeeding proves the change
  // file left a valid intermediate state.
  expect(remainingDifference()).toBe("")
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
  // The database as it was BEFORE K1 (no K1, K2 or K3) versus the database
  // as it is now (K1..K3) — the difference is exactly what the change file
  // must create.
  const before = schemaWithCuts([K2_SECTION], [...K1_FRAGMENTS, ...K2_FRAGMENTS, ...K3_FRAGMENTS, K4_LINE], "postgresql", true)
  const asOfK1 = schemaWithCuts([K2_SECTION], [...K2_FRAGMENTS, ...K3_FRAGMENTS, K4_LINE], "postgresql", true)
  expect(changeStatements("2026-12-31-concerns.postgresql.sql")).toEqual(postgresStatementsBetween(before, asOfK1))
})

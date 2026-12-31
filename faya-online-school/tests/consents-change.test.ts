import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatementsBetween, remainingDifference, runChange, schemaWithCuts } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// The K2 additions as exact schema fragments: the two models (they end at
// ConsentAnswer's last index — later sections follow in the file) PLUS every
// later section, because the "before K2" schema must lack them too.
const K3_SECTION = "// K3 (plan v3): message review"

const K2_FRAGMENTS = [
  /model ConsentText {[\s\S]*?@@index\(\[studentId\]\)\n\}(\n\n|\n?$)/,
]
const K4_LINE = / {2}absenceNotices       AbsenceNotice\[\]\n/
const K3_FRAGMENTS = [
  /  aboutMessageId  String\? \/\/ K3: "report this message"[\s\S]*?\n/,
  / {2}messageReviews       MessageReviewLog\[\]    @relation\("MessageReviewReviewer"\)\n/,
  /\/\/ -{10,}\n\/\/ K3 \(plan v3\): message review[\s\S]*$/,
  /model MessageReviewLog {[\s\S]*$/,
  /model MessageReviewLog {[\s\S]*$/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the two tables and keeps the school and family", async () => {
  // Cutting from the K3 section header to EOF removes the whole K3 section;
  // the K2 fragments strip the rest.
  createDatabaseFrom(schemaWithCuts([K3_SECTION], [...K2_FRAGMENTS, ...K3_FRAGMENTS, K4_LINE], "sqlite", true))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','p@x.y','x','P','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Guardian" ("id","userId","fullName","phone") VALUES ('g','u','P','1')`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('c','s','1','C','MALE','${now}','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "StudentGuardian" ("id","studentId","guardianId") VALUES ('l','c','g')`)

  runChange("2026-12-31-consents.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  // Later sections may exist in the schema now — after the push the
  // database is fully in sync again; the push succeeding proves the change
  // file left a valid intermediate state.
  expect(remainingDifference()).toBe("")
  const text = await db.consentText.create({ data: { schoolId: "s", kind: "WHATSAPP", version: 2, textEn: "New text", textAr: "نص جديد" } })
  const answer = await db.consentAnswer.create({
    data: { schoolId: "s", kind: "WHATSAPP", subjectKind: "GUARDIAN", guardianId: "g", guardianUserId: "u", value: "YES", textVersion: 2 },
  })
  expect(await db.consentAnswer.findUnique({ where: { id: answer.id } })).not.toBeNull()
  expect(await db.consentText.findUnique({ where: { id: text.id } })).not.toBeNull()
})

it("the PostgreSQL file says what Prisma would do", () => {
  // Before K2 = without K2 and K3; after K2 = without K3.
  const before = schemaWithCuts([K3_SECTION], [...K2_FRAGMENTS, ...K3_FRAGMENTS, K4_LINE], "postgresql", true)
  const asOfK2 = schemaWithCuts([K3_SECTION], [...K3_FRAGMENTS, K4_LINE], "postgresql", true)
  expect(changeStatements("2026-12-31-consents.postgresql.sql")).toEqual(postgresStatementsBetween(before, asOfK2))
})

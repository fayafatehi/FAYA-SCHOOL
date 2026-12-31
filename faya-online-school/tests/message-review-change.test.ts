import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatementsBetween, remainingDifference, runChange, schemaWithCuts, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// The K3 additions as exact schema fragments: the ConcernReport column + its
// relation, the Message back-relation, the User back-relation, and the
// MessageReviewLog model at the end of the file.
const K4_LINE = / {2}absenceNotices       AbsenceNotice\[\]\n/
const ADDED = [
  /  aboutMessageId  String\? \/\/ K3: "report this message"[\s\S]*?\n/,
  / {2}messageReviews       MessageReviewLog\[\]    @relation\("MessageReviewReviewer"\)\n/,
  /\/\/ -{10,}\n\/\/ K3 \(plan v3\): message review[\s\S]*$/,
  / {2}absenceNotices       AbsenceNotice\[\]\n/,
  /\/\/ -{10,}\n\/\/ K4 \(plan v3\): absence messages[\s\S]*$/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the table and the column and keeps everything readable", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','r@x.y','x','R','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Message" ("id","senderId","recipientId","subject","body") VALUES ('m','u','u','S','B')`)
  await db.$executeRawUnsafe(`INSERT INTO "ConcernReport" ("id","schoolId","referenceNo","reporterRole","aboutKind","category","body","updatedAt") VALUES ('cr','s',1,'PARENT','SELF','OTHER','Concern body','${now}')`)

  runChange("2026-12-31-message-review.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  // Later sections may exist in the schema now — after the push the
  // database is fully in sync again; the push succeeding proves the change
  // file left a valid intermediate state.
  expect(remainingDifference()).toBe("")
  const look = await db.messageReviewLog.create({
    data: { schoolId: "s", reviewerUserId: "u", targetKind: "PERSON", targetId: "u", periodFrom: new Date(now), periodTo: new Date(now), reason: "A recorded reason for this look." },
  })
  // The concern keeps its message link (a plain column — the reader fetches
  // the message by id).
  await db.concernReport.update({ where: { id: "cr" }, data: { aboutMessageId: "m" } })
  expect((await db.concernReport.findUniqueOrThrow({ where: { id: "cr" } })).aboutMessageId).toBe("m")
  expect(await db.message.findUnique({ where: { id: "m" } })).not.toBeNull()
  expect(await db.messageReviewLog.findUnique({ where: { id: look.id } })).not.toBeNull()
})

it("the PostgreSQL file says what Prisma would do", () => {
  const before = schemaWithout(ADDED, "postgresql")
  const asOfK3 = schemaWithCuts(["// K4 (plan v3): absence messages"], [K4_LINE], "postgresql", true)
  expect(changeStatements("2026-12-31-message-review.postgresql.sql")).toEqual(postgresStatementsBetween(before, asOfK3))
})

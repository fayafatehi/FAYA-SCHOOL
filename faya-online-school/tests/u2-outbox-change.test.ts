import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// U2: the NotificationDelivery additions and AbsenceNotice.deliveryId. The
// new columns sit between createdAt and the relations block on the delivery
// model — the fragments are unique to this change.
const ADDED = [
  // The status and error COLUMNS existed before U2 (only their comments
  // changed) — the fragments cover what is really new.
  / {2}reason\s+String\?\s+\/\/ why a row was CANCELLED.*\n/,
  / {2}\/\/ U2: nothing goes out twice[\s\S]*?dedupeKey\s+String\s+@unique\n/,
  / {2}\/\/ U2: what the row is for — the expiry and the priority come from it\.\n {2}kind\s+String\s+@default\("BROADCAST"\) \/\/ .*\n {2}sourceId\s+String\?\s+\/\/ .*\n/,
  / {2}\/\/ U2: after this the row makes no sense; later it becomes EXPIRED\.\n {2}expireAt\s+DateTime\?\n/,
  / {2}\/\/ U2: the sender's bookkeeping — the claim, the growing pauses\.\n {2}lastAttemptAt\s+DateTime\?\n {2}nextTryAt\s+DateTime\?\n {2}\/\/ U3: the provider's own message id, for the results that come back later\.\n {2}providerId String\?\n/,
  / {2}deliveryId\s+String\?\s+\/\/ U2: the outbox row that carries the message\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file backfills the dedupe keys and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','U2','U2','U2','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "NotificationDelivery" ("id","schoolId","channel","provider","recipient","body","status","attempts","sentAt","createdAt") VALUES ('d1','s','SMS','console','+967771234598','old body','SENT',1,'${now}','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "AbsenceNotice" ("id","schoolId","guardianId","date","kind","channel","status","createdAt") VALUES ('an1','s','g1','${now}','NOTICE','WHATSAPP','PENDING','${now}')`)

  runChange("2027-01-02-u2-outbox.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  expect(remainingDifference()).toBe("")

  // The old row is intact and carries a LEGACY dedupe key — it is still shown.
  const d1 = await db.notificationDelivery.findUniqueOrThrow({ where: { id: "d1" } })
  expect(d1).toEqual(expect.objectContaining({ status: "SENT", dedupeKey: "LEGACY:d1", kind: "BROADCAST" }))
  expect(await db.notificationDelivery.count()).toBe(1)

  // The unique index works and the new fields hold.
  await db.notificationDelivery.create({
    data: { schoolId: "s", channel: "SMS", provider: "queued", body: "new", status: "QUEUED", dedupeKey: "REMINDER:FEES:i:g:SMS:20261201", kind: "REMINDER", sourceId: "i", expireAt: new Date(), providerId: null },
  })
  expect(await db.notificationDelivery.count({ where: { kind: "REMINDER" } })).toBe(1)

  // The notice carries its delivery link.
  await db.absenceNotice.update({ where: { id: "an1" }, data: { deliveryId: "d1" } })
  expect((await db.absenceNotice.findUniqueOrThrow({ where: { id: "an1" } })).deliveryId).toBe("d1")
})

it("the PostgreSQL file says what Prisma would do, plus the backfill", () => {
  const schemaStatements = postgresStatements(schemaWithout(ADDED, "postgresql"))
  const changeFile = changeStatements("2027-01-02-u2-outbox.postgresql.sql")
  // The change file keeps the DEFAULT '' the real data needs (Prisma's diff
  // runs on an empty table and omits it) — compare with it normalised away.
  const normalized = changeFile.map((s) => s.replace(" NOT NULL DEFAULT ''", " NOT NULL"))
  for (const s of schemaStatements) expect(normalized).toContain(s)
  expect(changeFile.filter((s) => s.startsWith("UPDATE")).length).toBe(1)
})

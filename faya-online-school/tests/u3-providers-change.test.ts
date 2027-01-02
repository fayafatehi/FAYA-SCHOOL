import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// U3: NotificationDelivery.payload — the JSON the sender needs beyond the
// text. It sits after providerId on the delivery model.
const ADDED = [/ {2}\/\/ U3: what the sender needs beyond the text[\s\S]*?payload {4,}String\?\n/]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the payload column and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','U3','U3','U3','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "NotificationDelivery" ("id","schoolId","channel","provider","recipient","body","status","attempts","sentAt","dedupeKey","kind","createdAt") VALUES ('p1','s','WHATSAPP','meta','+967771234598','old','SENT',1,'${now}','LEGACY:p1','BROADCAST','${now}')`)

  runChange("2027-01-02-u3-providers.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  expect(remainingDifference()).toBe("")

  const d1 = await db.notificationDelivery.findUniqueOrThrow({ where: { id: "p1" } })
  expect(d1).toEqual(expect.objectContaining({ status: "SENT", payload: null }))

  await db.notificationDelivery.update({
    where: { id: "p1" },
    data: { payload: JSON.stringify({ templateKind: "GENERAL", lang: "ar", values: ["أحمد", "+967123"] }) },
  })
  const stored = JSON.parse((await db.notificationDelivery.findUniqueOrThrow({ where: { id: "p1" } })).payload ?? "{}")
  expect(stored).toEqual({ templateKind: "GENERAL", lang: "ar", values: ["أحمد", "+967123"] })
})

it("the PostgreSQL file says what Prisma would do", () => {
  const schemaStatements = postgresStatements(schemaWithout(ADDED, "postgresql"))
  const changeFile = changeStatements("2027-01-02-u3-providers.postgresql.sql")
  for (const s of schemaStatements) expect(changeFile).toContain(s)
})

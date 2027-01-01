import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// M5: the Closing/ClosingLine tables and the Payment/Refund closingId
// columns as exact schema fragments.
const ADDED = [
  // Payment's closingId (4-space padding), then Refund's (5-space padding),
  // then one index line per model, then the back-relations and the two new
  // tables.
  / {2}closingId    String\?\n/,
  / {2}closing Closing\? @relation\(fields: \[closingId\], references: \[id\]\)\n/,
  / {2}@@index\(\[closingId\]\)\n/,
  / {2}closingId     String\?\n/,
  / {2}closing    Closing\? @relation\(fields: \[closingId\], references: \[id\]\)\n/,
  / {2}@@index\(\[closingId\]\)\n/,
  / {2}closings           Closing\[\]\n/,
  / {2}closingsClosed      Closing\[\]              @relation\("ClosingCloser"\)\n/,
  / {2}closingsConfirmed   Closing\[\]              @relation\("ClosingConfirmer"\)\n/,
  /\/\/ M5: the daily closing\.[\s\S]*?@@index\(\[closingId\]\)\n\}\n\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the tables and the columns and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','r@x.y','x','R','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('st','s','NO-1','Child','MALE','2015-01-01T00:00:00.000Z','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Invoice" ("id","schoolId","studentId","invoiceNo","issueDate","total","paid") VALUES ('i1','s','st','INV-1','2026-09-01T00:00:00.000Z',1000,400)`)
  await db.$executeRawUnsafe(`INSERT INTO "Payment" ("id","invoiceId","receiptNo","amount","method","paidAt") VALUES ('p1','i1','RCP-1',400,'CASH','2026-09-02T00:00:00.000Z')`)
  await db.$executeRawUnsafe(`INSERT INTO "Refund" ("id","schoolId","paymentId","amount","reason","status","createdAt") VALUES ('r1','s','p1',100,'Paid back','PAID','2026-09-03T00:00:00.000Z')`)

  runChange("2027-01-01-daily-closing.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  expect(remainingDifference()).toBe("")
  // The planted rows survive with closingId empty — money made BEFORE this
  // change stays without a closing, and the screen says once how many there
  // are and what they add up to.
  expect(await db.payment.findUniqueOrThrow({ where: { id: "p1" } })).toEqual(expect.objectContaining({ receiptNo: "RCP-1", amount: 400, closingId: null }))
  expect(await db.refund.findUniqueOrThrow({ where: { id: "r1" } })).toEqual(expect.objectContaining({ amount: 100, status: "PAID", closingId: null }))
  // The new tables take rows.
  const closing = await db.closing.create({ data: { schoolId: "s", closingNo: "CLS-2026-0001", from: new Date(now), to: new Date(now), status: "OPEN", closedById: "u" } })
  await db.closingLine.create({ data: { closingId: closing.id, method: "CASH", countPayments: 1, received: 400, givenBack: 100, expected: 300, counted: 300, difference: 0 } })
  await db.payment.update({ where: { id: "p1" }, data: { closingId: closing.id } })
  expect((await db.closing.findUniqueOrThrow({ where: { id: closing.id }, include: { payments: true, lines: true } })).payments).toHaveLength(1)
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2027-01-01-daily-closing.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

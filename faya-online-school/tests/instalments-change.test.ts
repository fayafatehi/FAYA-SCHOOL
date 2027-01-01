import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// M4: the Instalment model as exact schema fragments — the Invoice
// back-relation and the model block.
const ADDED = [
  / {2}\/\/ M4: why staff gave this invoice its instalment plan\..*\n {2}planReason String\?\n/,
  / {2}instalments Instalment\[\]\n/,
  /\/\/ M4: an invoice can be paid in instalments[\s\S]*?@@unique\(\[invoiceId, number\]\)\n {2}@@index\(\[invoiceId\]\)\n\}\n\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the table and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('st','s','NO-1','Child','MALE','2015-01-01T00:00:00.000Z','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Invoice" ("id","schoolId","studentId","invoiceNo","issueDate","total","paid") VALUES ('i1','s','st','INV-1','2026-09-01T00:00:00.000Z',1000,400)`)

  runChange("2027-01-01-instalments.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  expect(remainingDifference()).toBe("")
  // The invoice row survives untouched (no invoice had a plan before M4).
  expect(await db.invoice.findUniqueOrThrow({ where: { id: "i1" } })).toEqual(expect.objectContaining({ total: 1000, paid: 400 }))
  // The new table takes a plan; the same part number twice is refused.
  await db.instalment.create({ data: { invoiceId: "i1", number: 1, dueDate: new Date(now), amount: 500 } })
  await expect(db.instalment.create({ data: { invoiceId: "i1", number: 1, dueDate: new Date(now), amount: 500 } })).rejects.toThrow()
  await db.instalment.create({ data: { invoiceId: "i1", number: 2, dueDate: new Date(now), amount: 500 } })
  expect((await db.invoice.findUniqueOrThrow({ where: { id: "i1" }, include: { instalments: true } })).instalments).toHaveLength(2)
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2027-01-01-instalments.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

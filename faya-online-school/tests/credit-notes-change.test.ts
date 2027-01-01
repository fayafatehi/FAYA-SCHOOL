import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// M3: the schema additions as exact fragments — the Invoice credited/refunded
// columns, the Refund payout columns, and the CreditNote model.
const ADDED = [
  /\/\/ M3: the rule for what is owed lives in src\/lib\/invoice-money\.ts\.[\s\S]*?refunded Float @default\(0\)\n/,
  / {2}creditNotes CreditNote\[\]\n/,
  /\/\/ M3: marking a refund as PAID records who paid it out[\s\S]*?reference     String\?\n/,
  / {2}paidBy     User\?    @relation\("RefundPayer", fields: \[paidById\], references: \[id\]\)\n/,
  / {2}refundsPaid         Refund\[\]               @relation\("RefundPayer"\)\n/,
  / {2}creditNotesRequested CreditNote\[\]          @relation\("CreditNoteRequester"\)\n/,
  / {2}creditNotesDecided  CreditNote\[\]           @relation\("CreditNoteDecider"\)\n/,
  / {2}creditNotes        CreditNote\[\]\n/,
  // The CreditNote model sits right after Refund with no section separator —
  // cut from its M3 comment to its closing brace.
  /\/\/ M3: a credit note takes an invoice[\s\S]*?@@index\(\[status\]\)\n\}\n\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the columns and the table and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','r@x.y','x','R','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('st','s','NO-1','Child','MALE','2015-01-01T00:00:00.000Z','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Invoice" ("id","schoolId","studentId","invoiceNo","issueDate","total","paid") VALUES ('i1','s','st','INV-1','2026-09-01T00:00:00.000Z',1000,400)`)
  await db.$executeRawUnsafe(`INSERT INTO "Payment" ("id","invoiceId","receiptNo","amount","method","paidAt") VALUES ('p1','i1','RCP-1',400,'CASH','2026-09-02T00:00:00.000Z')`)
  await db.$executeRawUnsafe(`INSERT INTO "Refund" ("id","schoolId","paymentId","amount","reason","status","decidedById","createdAt") VALUES ('r1','s','p1',100,'Wrong line','APPROVED','u','2026-09-03T00:00:00.000Z')`)

  runChange("2027-01-01-credit-notes.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  expect(remainingDifference()).toBe("")
  // Every planted row survives; the new columns start at their defaults.
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: "i1" } })
  expect(invoice).toEqual(expect.objectContaining({ total: 1000, paid: 400, credited: 0, refunded: 0 }))
  const refund = await db.refund.findUniqueOrThrow({ where: { id: "r1" } })
  expect(refund).toEqual(expect.objectContaining({ amount: 100, status: "APPROVED", paidById: null, method: null }))
  // NO backfill on purpose: an old APPROVED refund says nothing about money
  // that left — only refunds marked paid AFTER the change join refunded.
  // The new table takes rows through the client.
  const note = await db.creditNote.create({
    data: { schoolId: "s", invoiceId: "i1", creditNo: "CRN-2026-0001", amount: 100, reason: "Wrong line on the invoice", status: "PENDING", requestedById: "u" },
  })
  expect(note.creditNo).toBe("CRN-2026-0001")
  expect((await db.invoice.findUniqueOrThrow({ where: { id: "i1" }, include: { creditNotes: true } })).creditNotes).toHaveLength(1)
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2027-01-01-credit-notes.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

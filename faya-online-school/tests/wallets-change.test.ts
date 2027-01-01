import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// M2: the two walletName columns as exact schema fragments — one on Payment,
// one on PaymentIntent.
const ADDED = [
  /\/\/ M2: the wallet's name exactly as it was on the day of the payment[\s\S]*?walletName   String\?\n/,
  /\/\/ M2: the wallet's name exactly as it was on the day of the request\.\n  walletName     String\?\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the two columns and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('st','s','NO-1','Child','MALE','2015-01-01T00:00:00.000Z','${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "Invoice" ("id","schoolId","studentId","invoiceNo","issueDate","total","paid") VALUES ('i1','s','st','INV-1','2026-09-01T00:00:00.000Z',1000,400)`)
  await db.$executeRawUnsafe(`INSERT INTO "Payment" ("id","invoiceId","receiptNo","amount","method","paidAt") VALUES ('p1','i1','RCP-1',400,'CASH','2026-09-02T00:00:00.000Z')`)
  await db.$executeRawUnsafe(`INSERT INTO "PaymentIntent" ("id","schoolId","invoiceId","amount","method","status","createdAt") VALUES ('pi1','s','i1',100,'BANK_TRANSFER','AWAITING_CONFIRMATION','2026-09-03T00:00:00.000Z')`)

  runChange("2027-01-01-wallets.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  expect(remainingDifference()).toBe("")
  // The old rows survive with the column empty — no payment before M2 was
  // made by wallet, so no family suddenly shows a wallet receipt.
  const payment = await db.payment.findUniqueOrThrow({ where: { id: "p1" } })
  expect(payment).toEqual(expect.objectContaining({ receiptNo: "RCP-1", amount: 400, method: "CASH", walletName: null }))
  const intent = await db.paymentIntent.findUniqueOrThrow({ where: { id: "pi1" } })
  expect(intent).toEqual(expect.objectContaining({ method: "BANK_TRANSFER", status: "AWAITING_CONFIRMATION", walletName: null }))
  // A wallet payment can be stored through the new column.
  await db.payment.update({ where: { id: "p1" }, data: { walletName: "Jaibi Wallet" } })
  expect((await db.payment.findUniqueOrThrow({ where: { id: "p1" } })).walletName).toBe("Jaibi Wallet")
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2027-01-01-wallets.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

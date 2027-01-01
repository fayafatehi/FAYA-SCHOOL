import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// M1: the Invoice additions as exact schema fragments — the column + its
// relation and index on Invoice, and the back-relation on AcademicYear.
const ADDED = [
  /\/\/ M1: the school year the invoice bills\.[\s\S]*?academicYearId String\?\n/,
  / {2}academicYear AcademicYear\? @relation\(fields: \[academicYearId\], references: \[id\], onDelete: SetNull\)\n/,
  // Invoice is the only model whose academicYearId index sits between a
  // status index and the model's closing brace — the lookbehind keeps the
  // status index (old schema) while removing only the new line.
  /(?<= {2}@@index\(\[status\]\)\n) {2}@@index\(\[academicYearId\]\)\n(?=\})/,
  / {2}invoices      Invoice\[\]\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the column, backfills the year from the notes and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`)
  // Two years, two grades: the backfill must pick the ONE year whose name
  // matches the invoice's notes ("<year> · <grade>") whatever other
  // year/grade rows exist.
  await db.$executeRawUnsafe(`INSERT INTO "AcademicYear" ("id","schoolId","name","nameAr","startDate","endDate","isActive") VALUES ('y1','s','2026-2027','2026-2027','2026-08-01T00:00:00.000Z','2027-06-30T00:00:00.000Z',1)`)
  await db.$executeRawUnsafe(`INSERT INTO "AcademicYear" ("id","schoolId","name","nameAr","startDate","endDate","isActive") VALUES ('y2','s','2027-2028','2027-2028','2027-08-01T00:00:00.000Z','2028-06-30T00:00:00.000Z',0)`)
  await db.$executeRawUnsafe(`INSERT INTO "GradeLevel" ("id","schoolId","name","nameAr","level") VALUES ('g1','s','G1','G1',1)`)
  await db.$executeRawUnsafe(`INSERT INTO "GradeLevel" ("id","schoolId","name","nameAr","level") VALUES ('g2','s','G2','G2',2)`)
  await db.$executeRawUnsafe(`INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('st','s','NO-1','Child','MALE','2015-01-01T00:00:00.000Z','${now}')`)
  // inv1: generated-invoice notes that match exactly one year -> y1.
  await db.$executeRawUnsafe(`INSERT INTO "Invoice" ("id","schoolId","studentId","invoiceNo","issueDate","total","paid","notes") VALUES ('i1','s','st','INV-2026-0001','2026-09-01T00:00:00.000Z',500,200,'2026-2027 · G1')`)
  // inv2: notes that match nothing -> the column stays empty.
  await db.$executeRawUnsafe(`INSERT INTO "Invoice" ("id","schoolId","studentId","invoiceNo","issueDate","total","paid","notes") VALUES ('i2','s','st','INV-2026-0002','2026-09-02T00:00:00.000Z',300,0,'hand written note')`)
  // inv3: no notes at all -> the column stays empty.
  await db.$executeRawUnsafe(`INSERT INTO "Invoice" ("id","schoolId","studentId","invoiceNo","issueDate","total","paid") VALUES ('i3','s','st','INV-2026-0003','2026-09-03T00:00:00.000Z',100,0)`)

  runChange("2027-01-01-invoice-academic-year.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  // The change file left a valid intermediate state: db push succeeded and
  // nothing differs from prisma/schema.prisma.
  expect(remainingDifference()).toBe("")

  const rows = await db.invoice.findMany({ orderBy: { id: "asc" } })
  expect(rows).toHaveLength(3)
  expect(rows.find((r) => r.id === "i1")).toEqual(expect.objectContaining({ academicYearId: "y1", total: 500, paid: 200, notes: "2026-2027 · G1" }))
  expect(rows.find((r) => r.id === "i2")?.academicYearId).toBeNull()
  expect(rows.find((r) => r.id === "i3")?.academicYearId).toBeNull()
  // The student row is intact.
  expect(await db.student.findUniqueOrThrow({ where: { id: "st" } })).toEqual(expect.objectContaining({ studentNo: "NO-1" }))
  // The new relation works: the year carries its invoice.
  expect((await db.academicYear.findUniqueOrThrow({ where: { id: "y1" }, include: { invoices: true } })).invoices.map((i) => i.id)).toEqual(["i1"])
})

it("the PostgreSQL file says what Prisma would do, plus the backfill", () => {
  const schemaStatements = postgresStatements(schemaWithout(ADDED, "postgresql"))
  const changeFile = changeStatements("2027-01-01-invoice-academic-year.postgresql.sql")
  // Every schema statement Prisma would run is in the file...
  for (const s of schemaStatements) expect(changeFile).toContain(s)
  // ...alongside the notes -> academicYearId backfill.
  expect(changeFile.filter((s) => s.startsWith("UPDATE")).length).toBe(1)
})

import { createTestDatabase, prismaCli, removeTestDatabase } from "./helpers/test-db"

import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

const run = () => prismaCli("db", "execute", "--file", "prisma/changes/2026-12-24-school-arabic-name.sql", "--schema", "prisma/schema.prisma")

beforeAll(createTestDatabase)
afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the name change file updates the saved Arabic name and nothing else", async () => {
  const before = await db.school.create({ data: { name: "FAYA", nameAr: "مدرسة \u0641\u0627\u064a\u0629 الإلكترونية", code: "A", phone: "1" } })
  const other = await db.school.create({ data: { name: "Other", nameAr: "مدرسة النور", code: "B" } })
  run()
  run()
  const after = await db.school.findUniqueOrThrow({ where: { id: before.id } })
  expect({ ...after, updatedAt: null }).toEqual({ ...before, nameAr: "مدرسة فايا الإلكترونية", updatedAt: null })
  expect(await db.school.findUniqueOrThrow({ where: { id: other.id } })).toEqual(other)
})

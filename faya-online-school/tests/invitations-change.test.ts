import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

const ADDED = [/\/\/\/ A one-time link that staff copy[\s\S]*?\n}\n\n/, / {2}invitations +Invitation\[\]\n/, / {2}invitations +Invitation\[\]\n/, / {2}invitations +Invitation\[\]\n/]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the table and keeps every login and parent link", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  for (const sql of [
    `INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`,
    `INSERT INTO "User" ("id","email","passwordHash","fullName","updatedAt") VALUES ('u','p@x.y','x','P','${now}')`,
    `INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('c','s','1','C','MALE','${now}','${now}')`,
    `INSERT INTO "Guardian" ("id","userId","fullName","phone") VALUES ('g','u','P','1')`,
    `INSERT INTO "StudentGuardian" ("id","studentId","guardianId") VALUES ('l','c','g')`,
  ]) await db.$executeRawUnsafe(sql)

  runChange("2026-12-24-invitations.sqlite.sql")
  expect(remainingDifference()).toBe("")
  expect(await db.invitation.count()).toBe(0)
  prismaCli("db", "push", "--skip-generate")
  expect(await db.guardian.findMany({ include: { students: true } })).toEqual([expect.objectContaining({ id: "g", userId: "u", students: [expect.objectContaining({ studentId: "c" })] })])
})

it("the PostgreSQL file says what Prisma would do", () => {
  expect(changeStatements("2026-12-24-invitations.postgresql.sql")).toEqual(postgresStatements(schemaWithout(ADDED, "postgresql")))
})

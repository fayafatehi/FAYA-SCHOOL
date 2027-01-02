import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// U1: the User additions and the RecoveryCode table as exact schema
// fragments. The LoginAttempt.stage column sits between success and ip, and
// the User columns between mfaEnabled and isActive — the lookbehind keeps the
// old lines while removing only the new ones.
const ADDED = [
  /\/\/ U1: one-time recovery codes \("I don't have my phone"\)\. Ten per generation,\n\/\/ shown once in plain text, stored only as a hash, each good for one sign-in\.\nmodel RecoveryCode \{[\s\S]*?\n\}\n/,
  / {2}\/\/ U1: the key waits here until the first code confirms it — an earlier\n {2}\/\/ two-step sign-in stays as it is until then\.\n {2}mfaPendingSecret String\?\n/,
  / {2}\/\/ U1: the last used 30-second step[\s\S]*?lastTotpStep\s+Int\s+@default\(0\)\n/,
  / {2}\/\/ U1: raised on every password change[\s\S]*?sessionVersion\s+Int\s+@default\(0\)\n/,
  / {2}\/\/ U1: which step the attempt belonged to — the password or the code\.\n {2}stage\s+String\s+@default\("PASSWORD"\)\n/,
  /(?<= {2}loginAttempts LoginAttempt\[\]\n) {2}\/\/ U1: one-time sign-in codes, stored only as hashes\.\n {2}recoveryCodes RecoveryCode\[\]\n/,
]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file adds the columns and the table and keeps every row", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-01T00:00:00.000Z"
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","mfaEnabled","isActive","failedAttempts","updatedAt") VALUES ('u1','old@u1.test','x','Old User',1,1,2,'${now}')`)
  await db.$executeRawUnsafe(`INSERT INTO "LoginAttempt" ("id","email","userId","success","ip") VALUES ('la1','old@u1.test','u1',0,'10.1.1.1')`)
  // A second user with mfaSecret already set (nobody was expected to have
  // one, but the column must survive untouched).
  await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","passwordHash","fullName","mfaEnabled","mfaSecret","isActive","failedAttempts","updatedAt") VALUES ('u2','old2@u1.test','x','Second User',1,'OLDSECRET','1'='1',0,'${now}')`)

  runChange("2027-01-02-u1-sign-in.sqlite.sql")
  prismaCli("db", "push", "--skip-generate")

  // The change file left a valid intermediate state: db push succeeded and
  // nothing differs from prisma/schema.prisma.
  expect(remainingDifference()).toBe("")

  // The rows are intact and the new columns carry their defaults.
  const u1 = await db.user.findUniqueOrThrow({ where: { id: "u1" } })
  expect(u1).toEqual(expect.objectContaining({ email: "old@u1.test", sessionVersion: 0, lastTotpStep: 0, mfaEnabled: true }))
  expect(u1.mfaPendingSecret).toBeNull()
  const u2 = await db.user.findUniqueOrThrow({ where: { id: "u2" } })
  expect(u2.mfaSecret).toBe("OLDSECRET")
  expect(u2.sessionVersion).toBe(0)

  // The LoginAttempt row survived with its stage default.
  const attempt = await db.$queryRawUnsafe<{ stage: string }[]>(`SELECT "stage" FROM "LoginAttempt" WHERE "id" = 'la1'`)
  expect(attempt).toHaveLength(1)
  expect(attempt[0].stage).toBe("PASSWORD")

  // The new table works: one-time codes hang off the user.
  await db.recoveryCode.create({ data: { userId: "u1", hash: "hash-one" } })
  expect(await db.recoveryCode.count({ where: { userId: "u1", usedAt: null } })).toBe(1)
})

it("the PostgreSQL file says what Prisma would do", () => {
  const schemaStatements = postgresStatements(schemaWithout(ADDED, "postgresql"))
  const changeFile = changeStatements("2027-01-02-u1-sign-in.postgresql.sql")
  for (const s of schemaStatements) expect(changeFile).toContain(s)
})

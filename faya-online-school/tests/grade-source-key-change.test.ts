import { prismaCli, removeTestDatabase } from "./helpers/test-db"
import { changeStatements, createDatabaseFrom, postgresStatements, remainingDifference, runChange, schemaWithout } from "./helpers/schema-change"
import { db } from "@/lib/prisma"

jest.setTimeout(60_000)

// R3 adds the unique `sourceKey` to GradeRecord and converts the rows the old
// feed wrote (note "fed:exam:<resultId>" / "fed:submission:<submissionId>")
// into source keys, dropping the duplicate copies the old race bug could
// make. Grades entered by hand stay exactly as they are.
const ADDED = [/ {2}\/\/\/ R3: provenance[\s\S]*?sourceKey +String\?\n/, / {2}@@unique\(\[sourceKey\]\)\n/]

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("the SQLite file converts fed notes to source keys and removes copies", async () => {
  createDatabaseFrom(schemaWithout(ADDED))
  const now = "2026-12-24T07:00:00.000Z"
  const earlier = "2026-12-20T07:00:00.000Z"
  for (const sql of [
    `INSERT INTO "School" ("id","name","nameAr","code","updatedAt") VALUES ('s','S','S','S','${now}')`,
    `INSERT INTO "AcademicYear" ("id","schoolId","name","nameAr","startDate","endDate") VALUES ('y','s','Y','Y','${now}','${now}')`,
    `INSERT INTO "Term" ("id","academicYearId","name","nameAr","startDate","endDate") VALUES ('t','y','T','T','${now}','${now}')`,
    `INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('c1','s','1','C1','MALE','${now}','${now}')`,
    `INSERT INTO "Student" ("id","schoolId","studentNo","fullName","gender","dateOfBirth","updatedAt") VALUES ('c2','s','2','C2','MALE','${now}','${now}')`,
    `INSERT INTO "GradeLevel" ("id","schoolId","name","nameAr","level") VALUES ('g','s','G','G',1)`,
    `INSERT INTO "ClassRoom" ("id","schoolId","academicYearId","gradeLevelId","name","nameAr") VALUES ('r','s','y','g','R','R')`,
    `INSERT INTO "Subject" ("id","schoolId","code","name","nameAr") VALUES ('sub','s','M','M','M')`,
    `INSERT INTO "ClassSubject" ("id","classRoomId","subjectId") VALUES ('cs','r','sub')`,
    `INSERT INTO "Employee" ("id","schoolId","employeeNo","fullName","position","hireDate","isTeacher","updatedAt") VALUES ('emp','s','E1','T','Teacher','${now}',1,'${now}')`,
    `INSERT INTO "Exam" ("id","schoolId","termId","classRoomId","subjectId","title","type","examDate","totalScore","status") VALUES ('e1','s','t','r','sub','E1','QUIZ','${now}',100,'PUBLISHED')`,
    `INSERT INTO "ExamResult" ("id","examId","studentId","score","published","status","attemptNo") VALUES ('er1','e1','c1',60,1,'GRADED',1)`,
    `INSERT INTO "ExamResult" ("id","examId","studentId","score","published","status","attemptNo") VALUES ('er2','e1','c1',90,1,'GRADED',2)`,
    `INSERT INTO "Assignment" ("id","schoolId","classRoomId","subjectId","teacherId","title","dueDate") VALUES ('h1','s','r','sub','emp','H1','${now}')`,
    `INSERT INTO "Submission" ("id","assignmentId","studentId","status","attemptNo") VALUES ('su1','h1','c1','GRADED',1)`,
  ]) await db.$executeRawUnsafe(sql)

  // Old feed rows: two exam copies for the same exam+student (the race bug),
  // one homework row, and one hand-entered grade.
  await db.$executeRawUnsafe(
    `INSERT INTO "GradeRecord" ("id","termId","studentId","classSubjectId","type","score","maxScore","note","createdAt") VALUES ('g1','t','c1','cs','QUIZ',60,100,'fed:exam:er1','${earlier}')`
  )
  await db.$executeRawUnsafe(
    `INSERT INTO "GradeRecord" ("id","termId","studentId","classSubjectId","type","score","maxScore","note","createdAt") VALUES ('g2','t','c1','cs','QUIZ',90,100,'fed:exam:er2','${now}')`
  )
  await db.$executeRawUnsafe(
    `INSERT INTO "GradeRecord" ("id","termId","studentId","classSubjectId","type","score","maxScore","note","createdAt") VALUES ('g3','t','c1','cs','HOMEWORK',70,100,'fed:submission:su1','${now}')`
  )
  await db.$executeRawUnsafe(
    `INSERT INTO "GradeRecord" ("id","termId","studentId","classSubjectId","type","score","maxScore","note","createdAt") VALUES ('m1','t','c2','cs','QUIZ',77,100,'Teacher note','${now}')`
  )

  runChange("2026-12-24-grade-source-key.sqlite.sql")
  expect(remainingDifference()).toBe("")

  // The older exam copy is gone; the newest keeps the unique source key.
  const rows = await db.gradeRecord.findMany({ orderBy: { createdAt: "asc" } })
  const examRows = rows.filter((r) => r.sourceKey?.startsWith("exam:"))
  expect(examRows).toHaveLength(1)
  expect(examRows[0]).toEqual(expect.objectContaining({ score: 90, sourceKey: "exam:e1:c1", note: null }))
  expect(rows.find((r) => r.id === "g3")).toEqual(expect.objectContaining({ sourceKey: "submission:h1:c1", note: null }))
  // The hand-entered grade is untouched: same score, same note, no key.
  expect(rows.find((r) => r.id === "m1")).toEqual(expect.objectContaining({ score: 77, note: "Teacher note", sourceKey: null }))
  // The unique index really exists.
  await expect(db.gradeRecord.create({ data: { termId: "t", studentId: "c1", classSubjectId: "cs", type: "QUIZ", score: 1, maxScore: 100, sourceKey: "exam:e1:c1" } })).rejects.toThrow()
  prismaCli("db", "push", "--skip-generate")
})

it("the PostgreSQL file says what Prisma would do, plus the conversion statements", () => {
  const schemaStatements = postgresStatements(schemaWithout(ADDED, "postgresql"))
  const changeFile = changeStatements("2026-12-24-grade-source-key.postgresql.sql")
  // Every schema statement Prisma would run is in the file...
  for (const s of schemaStatements) expect(changeFile).toContain(s)
  // ...alongside the note->sourceKey conversion and copy cleanup.
  expect(changeFile.filter((s) => s.startsWith("UPDATE") || s.startsWith("DELETE")).length).toBe(5)
})

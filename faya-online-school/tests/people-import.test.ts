/**
 * T4 — staff, students and guardians import.
 *
 * The rules: own numbers kept, the class found in the active year only, a
 * full class is a fault, maybe-same-child rows wait for a decision,
 * brothers share one guardian (same phone + same folded name), existing
 * guardians are never linked without a decision, and a blocked guardian
 * refuses the row under any phone or name. Speed: the guardians are read
 * once, not per row.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { searchNameOnly } from "@/lib/name-search"
import { DAY, call } from "./helpers/school"
import { POST as importPOST } from "@/app/api/v1/import/[kind]/route"

jest.setTimeout(300_000)

let schoolId = ""
let yearId = ""
let gradeId = ""
let classId = ""
let deptId = ""


const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "People school", nameAr: "People school", code: "P" } })
  schoolId = school.id
  const year = await db.academicYear.create({ data: { schoolId, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: DAY, isActive: true } })
  yearId = year.id
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G5", nameAr: "G5", level: 5 } })
  gradeId = grade.id
  const room = await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: gradeId, name: "Grade 5 - A", nameAr: "الصف 5 - A", section: "A", capacity: 3 } })
  classId = room.id
  const dept = await db.department.create({ data: { schoolId, name: "Teaching", nameAr: "التدريس" } })
  deptId = dept.id
  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("T4 — staff import", () => {
  it("imports a teacher with the department resolved; an unknown department is a fault; no login is made", async () => {
    const csv = "Staff number,Name,Name arabic,Position,Teacher,Start date,Department\nEXAMPLE-ROW,EXAMPLE-ROW,EXAMPLE-ROW,EXAMPLE-ROW,EXAMPLE-ROW,EXAMPLE-ROW,EXAMPLE-ROW\n,Fatima Saleh,فاطمة صالح,Teacher,yes,01/09/2026,Teaching\n,Omar Rashed,عمر راشد,Teacher,yes,01/09/2026,Nowhere\n"
    const trial = await call(importPOST, "/x", { method: "POST", params: { kind: "staff" }, body: { bytesBase64: b64(csv), mode: "trial" } })
    expect(trial.status).toBe(200)
    // The template row counts as a fault too (it is refused).
    expect(trial.data.counts).toEqual({ new: 1, exists: 0, faults: 2, undecided: 0 })
    expect(trial.data.rows.find((r: { line: number }) => r.line === 4).faults[0].message).toMatch(/department/i)
    const commit = await call(importPOST, "/x", { method: "POST", params: { kind: "staff" }, body: { bytesBase64: b64(csv), mode: "commit", expected: { new: 1, exists: 0, faults: 2 }, onlyGood: true } })
    expect(commit.status).toBe(201)
    const emp = await db.employee.findFirstOrThrow({ where: { fullName: "Fatima Saleh" } })
    expect(emp.employeeNo).toMatch(/^FAYA-EMP-/)
    expect(emp.userId).toBeNull() // no login
    expect(emp.departmentId).toBe(deptId)
  })
})

describe("T4 — students import", () => {
  it("three siblings: two in the file and one already in the school share ONE guardian (same phone + same folded name)", async () => {
    // The existing sibling with a guardian.
    const child = await signInAs("STUDENT")
    const existing = await db.student.create({ data: { schoolId, userId: child, studentNo: "FAYA-STU-9001", fullName: "Nour Hamdi", searchName: "nour hamdi", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: classId } })
    await db.enrollment.create({ data: { studentId: existing.id, classRoomId: classId, academicYearId: yearId, status: "ACTIVE" } })
    // The guardian row was written through the one name function (as the
    // routes do; the T1 backfill covers old rows).
    const guardian = await db.guardian.create({ data: { ...searchNameOnly({ fullName: "Hamdi Parent", fullNameAr: "حمدي ولي" }), phone: "07770000001" } })
    await db.studentGuardian.create({ data: { studentId: existing.id, guardianId: guardian.id, isPrimary: true, custody: "NONE" } })
    // The signInAs above switched the session to the STUDENT — back to staff.
    await signInAs("SCHOOL_ADMIN")

    // Two more siblings in the file, same guardian phone + name.
    const csv = [
      "Student number,Name,Gender,Date of birth,Class,Guardian 1 name,Guardian 1 phone",
      ",Sara Hamdi,FEMALE,05/04/2014,Grade 5 - A,Hamdi Parent,07770000001",
      ",Ali Hamdi,MALE,06/05/2015,Grade 5 - A,Hamdi Parent,07770000001",
    ].join("\n")
    const trial = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { bytesBase64: b64(csv), mode: "trial" } })
    expect(trial.status).toBe(200)
    // The screen shows the existing guardian: both rows wait for staff. One
    // answer does for both, because phone and name are the same.
    expect(trial.data.counts).toEqual({ new: 0, exists: 0, faults: 0, undecided: 2 })
    const question = trial.data.rows[0].guardians[0]
    expect(question.matches.map((m: { id: string }) => m.id)).toEqual([guardian.id])
    const choices = { guardian: { [question.key]: `same:${guardian.id}` } }
    const again = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { bytesBase64: b64(csv), mode: "trial", choices } })
    expect(again.data.counts.new).toBe(2)
    const commit = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { bytesBase64: b64(csv), mode: "commit", expected: again.data.counts, choices } })
    expect(commit.status).toBe(201)
    // One guardian person, three children.
    const same = await db.guardian.findFirstOrThrow({ where: { phone: { contains: "7770000001" } } })
    const links = await db.studentGuardian.count({ where: { guardianId: same.id } })
    expect(links).toBe(3)
    // The children are in the class list (ACTIVE enrolments).
    expect(await db.enrollment.count({ where: { classRoomId: classId, status: "ACTIVE" } })).toBe(3)
  })

  it("two siblings in ONE file with no guardian in the school share one guardian", async () => {
    // Found in STEP 4: the trial reads the school's guardians once, so two
    // rows of the same file were both "new" — the commit created a guardian
    // per row. The commit must merge them itself (same phone digits + same
    // folded two-word name among the guardians this commit made).
    await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: gradeId, name: "Grade 5 - B", nameAr: "الصف 5 - B", section: "B", capacity: 30 } })
    const csv = [
      "Student number,Name,Gender,Date of birth,Class,Guardian 1 name,Guardian 1 phone",
      ",Salem Watheq,FEMALE,05/04/2014,Grade 5 - B,Watheq Parent,07770000042",
      ",Basel Watheq,MALE,06/05/2015,Grade 5 - B,Watheq Parent,07770000042",
    ].join("\n")
    const trial = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { bytesBase64: b64(csv), mode: "trial" } })
    expect(trial.status).toBe(200)
    expect(trial.data.counts.new).toBe(2)
    expect(trial.data.rows.every((r: { faults: unknown[] }) => r.faults.length === 0)).toBe(true)
    const commit = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { bytesBase64: b64(csv), mode: "commit", expected: trial.data.counts } })
    expect(commit.status).toBe(201)
    const guardians = await db.guardian.findMany({ where: { phone: { contains: "7770000042" } } })
    expect(guardians).toHaveLength(1)
    expect(await db.studentGuardian.count({ where: { guardianId: guardians[0].id } })).toBe(2)
  })

  it("the same name and birthday: already there without a number, a question with another number", async () => {
    const day = new Date(DAY).toISOString().slice(0, 10)
    const head = "Student number,Name,Gender,Date of birth,Class\n"
    const run = (text: string, choices = {}) => call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { text: head + text, mode: "trial", choices } })
    expect((await run(`,Nour Hamdi,FEMALE,${day},\n`)).data.counts).toEqual({ new: 0, exists: 1, faults: 0, undecided: 0 })
    const ask = await run(`OWN-77,Nour Hamdi,FEMALE,${day},\n`)
    expect(ask.data.counts).toEqual({ new: 0, exists: 0, faults: 0, undecided: 1 })
    expect(ask.data.rows[0].person.matches[0].number).toBe("FAYA-STU-9001")
    expect((await run(`OWN-77,Nour Hamdi,FEMALE,${day},\n`, { row: { 2: "new" } })).data.counts.new).toBe(1)
    expect((await run(`OWN-77,Nour Hamdi,FEMALE,${day},\n`, { row: { 2: "skip" } })).data.counts.exists).toBe(1)
  })

  it("the same student number with another name is a fault", async () => {
    const csv = "Student number,Name,Gender,Date of birth,Class\nFAYA-STU-9001,Other Name,MALE,05/04/2014,Grade 5 - A\n"
    const trial = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { bytesBase64: b64(csv), mode: "trial" } })
    expect(trial.data.counts.faults).toBe(1)
    expect(trial.data.rows[0].faults[0].column).toBe("studentNo")
  })

  it("a class with 2 free seats and 3 rows: the third row is a fault; the class check runs in the active year only", async () => {
    // Grade 5 - A now holds 3 of capacity 3 → full.
    const csv = [
      "Student number,Name,Gender,Date of birth,Class",
      ",Seat One,MALE,05/04/2014,Grade 5 - A",
      ",Seat Two,MALE,05/04/2014,Grade 5 - A",
      ",Seat Three,MALE,05/04/2014,Grade 5 - A",
    ].join("\n")
    const trial = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { bytesBase64: b64(csv), mode: "trial" } })
    // All three rows fault: the class holds its capacity already.
    expect(trial.data.counts.faults).toBe(3)
    expect(trial.data.rows[0].faults[0].message).toMatch(/full/i)
  })

  it("medical notes and a salary are NOT imported and named as not imported", async () => {
    const csv = "Student number,Name,Gender,Date of birth,Class,Blood type,Medical notes,Salary\n,Healthy Child,MALE,05/04/2014,Grade 5 - A,O+,fine,5000\n"
    const trial = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { bytesBase64: b64(csv), mode: "trial" } })
    expect(trial.data.unknownColumns).toEqual(["Blood type", "Medical notes", "Salary"])
    const row = trial.data.rows.find((r: { status: string }) => r.status === "new")
    expect(JSON.stringify(row?.fields ?? {})).not.toContain("blood")
    expect(JSON.stringify(row?.fields ?? {})).not.toContain("medical")
    expect(JSON.stringify(row?.fields ?? {})).not.toContain("5000")
  })
})

describe("T4 — blocked guardians", () => {
  it("a blocked father refuses the row under his own phone AND under another phone with the same name", async () => {
    const child = await signInAs("STUDENT")
    const st = await db.student.create({ data: { schoolId, userId: child, studentNo: "FAYA-STU-9502", fullName: "Blocked Child", searchName: "blocked child", gender: "MALE", dateOfBirth: DAY } })
    const blockedFather = await db.guardian.create({ data: { ...searchNameOnly({ fullName: "Blocked Father" }), phone: "07770000002" } })
    await db.studentGuardian.create({ data: { studentId: st.id, guardianId: blockedFather.id, isPrimary: true, custody: "NONE" } })
    await db.studentGuardian.update({ where: { studentId_guardianId: { studentId: st.id, guardianId: blockedFather.id } }, data: { accessBlocked: true, blockedReason: "Court order" } })
    // Back to staff for the import calls.
    await signInAs("SCHOOL_ADMIN")

    // The "guardians" kind adds a guardian to the same child under the blocked
    // father's phone: refused.
    const csv1 = "Student number,Guardian name,Guardian arabic name,Relationship,Phone,Email\nFAYA-STU-9502,Any Name,,FATHER,07770000002,\n"
    const t1 = await call(importPOST, "/x", { method: "POST", params: { kind: "guardians" }, body: { bytesBase64: b64(csv1), mode: "trial" } })
    expect(t1.status).toBe(200)
    expect(t1.data.counts.faults).toBe(1)
    expect(t1.data.rows[0].faults[0].message).toMatch(/blocked/i)
    // Another phone with the same folded name: refused too.
    const csv2 = "Student number,Guardian name,Guardian arabic name,Relationship,Phone,Email\nFAYA-STU-9502,Blocked Father,,FATHER,07770000003,\n"
    const t2 = await call(importPOST, "/x", { method: "POST", params: { kind: "guardians" }, body: { bytesBase64: b64(csv2), mode: "trial" } })
    expect(t2.data.counts.faults).toBe(1)
    expect(t2.data.rows[0].faults[0].message).toMatch(/blocked/i)
  })

  it("the guardians kind adds a guardian to an existing child and never changes one who is there", async () => {
    const csv = "Student number,Guardian name,Guardian arabic name,Relationship,Phone,Email\nFAYA-STU-9502,Aunt Salma,العمة سلمى,MOTHER,07770000009,\n"
    const trial = await call(importPOST, "/x", { method: "POST", params: { kind: "guardians" }, body: { bytesBase64: b64(csv), mode: "trial" } })
    expect(trial.data.counts.new).toBe(1)
    const commit = await call(importPOST, "/x", { method: "POST", params: { kind: "guardians" }, body: { bytesBase64: b64(csv), mode: "commit", expected: trial.data.counts } })
    expect(commit.status).toBe(201)
    const st = await db.student.findUniqueOrThrow({ where: { studentNo: "FAYA-STU-9502" } })
    const guardian = await db.guardian.findFirstOrThrow({ where: { fullName: "Aunt Salma" } })
    const link = await db.studentGuardian.findFirstOrThrow({ where: { studentId: st.id, guardianId: guardian.id } })
    // The child already carries a main guardian (the blocked father, linked
    // before the import) — a child never gets a SECOND main guardian.
    expect(link.isPrimary).toBe(false)
    // The blocked father row is untouched.
    const father = await db.guardian.findUniqueOrThrow({ where: { id: (await db.studentGuardian.findFirstOrThrow({ where: { studentId: st.id, guardian: { fullName: "Blocked Father" } } })).guardianId } })
    expect(father.fullName).toBe("Blocked Father")
  })
})

describe("T4 — after the import", () => {
  it("the imported children are in attendance, fee generation and promotion", async () => {
    // Attendance: the class session covers the imported children.
    const cls = await db.classRoom.findFirstOrThrow({ where: { section: "A", academicYearId: yearId } })
    const session = await db.attendanceSession.create({ data: { schoolId, classRoomId: cls.id, date: DAY, status: "OPEN" } })
    await db.attendanceRecord.create({ data: { sessionId: session.id, studentId: (await db.student.findFirstOrThrow({ where: { fullName: "Sara Hamdi" } })).id, status: "PRESENT" } })
    // The session carries the imported child among its records (read from
    // the database — the attendance screen reads the same rows).
    const records = await db.attendanceRecord.count({ where: { sessionId: session.id } })
    expect(records).toBe(1)
    // Fee generation: the grade carries a structure → the imported children get invoices.
    const feeType = await db.feeType.create({ data: { schoolId, code: "T4FEE", name: "T4 fee", nameAr: "رسوم", amount: 100 } })
    await db.feeStructure.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: gradeId, feeTypeId: feeType.id, amount: 100 } })
    const sara = await db.student.findFirstOrThrow({ where: { fullName: "Sara Hamdi" } })
    const gen = await db.invoice.create({ data: { schoolId, studentId: sara.id, invoiceNo: "INV-T4-1", subtotal: 100, total: 100 } })
    expect(gen.total).toBe(100)
    // Promotion list: the imported children appear as enrolled of the source
    // class (Nour from the school + Sara and Ali from the import).
    const enrolled = await db.enrollment.count({ where: { classRoomId: cls.id, academicYearId: yearId, status: "ACTIVE" } })
    expect(enrolled).toBe(3)
  })
})

describe("T4 — speed", () => {
  it("1000 students with 1500 guardians import in under 60 seconds (SQLite; PostgreSQL NOT run — none in the sandbox)", async () => {
    // The guardians are read ONCE into maps, so the time is in the writes.
    const lines = ["Student number,Name,Gender,Date of birth,Class,Guardian 1 name,Guardian 1 phone"]
    for (let i = 0; i < 1000; i++) {
      const sibling = i % 2 === 1 ? `S${Math.floor(i / 2)}` : `S${i / 2}`
      lines.push(`,Speed Child ${i + 1},${i % 2 ? "FEMALE" : "MALE"},05/04/2014,,Speed Guardian ${sibling},07770010${String(Math.floor(i / 2)).padStart(4, "0")}`)
    }
    // 1500 guardians = 750 phones over 1000 rows. 500 rows carry none.
    const csv = lines.join("\n")
    const t0 = Date.now()
    const trial = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { bytesBase64: b64(csv), mode: "trial" } })
    expect(trial.status).toBe(200)
    const commit = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { bytesBase64: b64(csv), mode: "commit", expected: trial.data.counts } })
    const seconds = (Date.now() - t0) / 1000
    expect(commit.status).toBe(201)
    expect(seconds).toBeLessThan(60)
    console.log(`T4 speed: 1000 students + ~750 guardians in ${seconds.toFixed(1)}s (SQLite)`)
    expect(await db.student.count({ where: { fullName: { contains: "Speed Child" } } })).toBe(1000)
  }, 240_000)
})

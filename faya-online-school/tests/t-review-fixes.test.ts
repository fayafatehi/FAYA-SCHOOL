/**
 * The 25 points of the review of T1 to T5, each one tried the way staff do
 * it: through the real routes, with the bodies that the screens build.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { nameColumnsOf, proposeNameParts, searchNameOnly } from "@/lib/name-search"
import { buildStudentBody, studentFormOf } from "@/components/app/students-client"
import { buildImportBody, buildTrialBody, buildUndoBody, toBase64 } from "@/lib/import/screen"
import type { Choices, Counts, RowResult } from "@/lib/import/core"
import { faultsCsv, noteText, previewCell, stayText } from "@/components/app/import-client"
import { DAY, call } from "./helpers/school"
import { GET as importGET, POST as importPOST } from "@/app/api/v1/import/[kind]/route"
import { POST as undoPOST } from "@/app/api/v1/import/undo/route"
import { GET as studentsGET, POST as studentsPOST } from "@/app/api/v1/students/route"
import { GET as studentGET, PUT as studentPUT } from "@/app/api/v1/students/[id]/route"
import { PATCH as statusPATCH } from "@/app/api/v1/students/[id]/status/route"
import { POST as guardiansPOST } from "@/app/api/v1/students/[id]/guardians/route"
import { POST as promotePOST } from "@/app/api/v1/students/promote/route"
import { GET as staffGET, POST as staffPOST } from "@/app/api/v1/staff/route"
import { PUT as staffPUT } from "@/app/api/v1/staff/[id]/route"
import { PATCH as admissionPATCH } from "@/app/api/v1/admissions/[id]/route"
import { POST as enrollPOST } from "@/app/api/v1/admissions/[id]/enroll/route"

jest.setTimeout(240_000)

let schoolId = ""
let yearId = ""
let grade5 = ""
let classA = ""
let admin = ""
let officer = ""

const src = (text: string) => ({ bytes: null, text })
async function trial(kind: string, text: string, choices: Choices = {}) {
  const res = await call(importPOST, "/x", { method: "POST", params: { kind }, body: buildTrialBody(src(text), choices) })
  return res as Omit<typeof res, "data"> & { data: { counts: Counts; rows: RowResult[]; seats: { missing: number }[]; withoutClass: number; unknownColumns: string[] } }
}
async function run(kind: string, text: string, choices: Choices = {}, onlyGood = false) {
  const t = await trial(kind, text, choices)
  const c = await call(importPOST, "/x", { method: "POST", params: { kind }, body: buildImportBody(src(text), choices, t.data.counts, onlyGood) })
  return { t, c }
}
const preview = async (importNo: string) => {
  const job = await db.importJob.findUniqueOrThrow({ where: { importNo } })
  return call(undoPOST, "/x", { method: "POST", body: { jobId: job.id, mode: "preview" } })
}
const back = async (importNo: string) => call(undoPOST, "/x", { method: "POST", body: buildUndoBody((await preview(importNo)).data, "Wrong file") })
const jobs = () => db.importJob.count()
const student = (n: number, fullName: string, more: object = {}) =>
  db.student.create({ data: { schoolId, studentNo: `REV-${n}`, ...nameColumnsOf({ fullName }), fullName, gender: "MALE", dateOfBirth: DAY, ...more } })
const room = (section: string, capacity: number, more: object = {}) =>
  db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: grade5, name: `Grade 5 - ${section}`, nameAr: `الصف 5 - ${section}`, section, capacity, ...more } })
const enrol = (studentId: string, classRoomId: string) => db.enrollment.create({ data: { studentId, classRoomId, academicYearId: yearId } })

const KIDS = "Student number,Name,Name arabic,Gender,Date of birth,Class,Address,Guardian 1 name,Guardian 1 arabic name,Guardian 1 relationship,Guardian 1 phone,Guardian 2 name,Guardian 2 relationship,Guardian 2 phone\n"
const GUARDIANS = "Student number,Guardian name,Guardian arabic name,Relationship,Phone,Email\n"

beforeAll(async () => {
  createTestDatabase()
  schoolId = (await db.school.create({ data: { name: "Review school", nameAr: "Review school", code: "RV" } })).id
  yearId = (await db.academicYear.create({ data: { schoolId, name: "2026-2027", nameAr: "2026-2027 م", startDate: new Date("2026-09-01"), endDate: new Date("2027-06-30"), isActive: true } })).id
  grade5 = (await db.gradeLevel.create({ data: { schoolId, name: "G5", nameAr: "G5", level: 5 } })).id
  classA = (await room("A", 60)).id
  officer = await signInAs("ADMISSION_OFFICER")
  admin = await signInAs("SCHOOL_ADMIN")
})
beforeEach(() => signInAs("SCHOOL_ADMIN", admin))
afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("the student form", () => {
  const form = { ...studentFormOf({}), fullName: "Form Kid", dateOfBirth: "2014-05-04" }

  it("1. sends blood type and medical notes for a new student, and never for an edit", async () => {
    const made = await call(studentsPOST, "/x", { method: "POST", body: buildStudentBody({ ...form, bloodType: "O+", medicalNotes: "Asthma" }) })
    expect(made.status).toBe(201)
    expect(await db.student.findUnique({ where: { id: made.data.id } })).toMatchObject({ bloodType: "O+", medicalNotes: "Asthma" })
    const edit = await call(studentPUT, "/x", { method: "PUT", params: { id: made.data.id }, body: buildStudentBody({ ...form, address: "New" }, true) })
    expect(edit.status).toBe(200)
    expect(await db.student.findUnique({ where: { id: made.data.id } })).toMatchObject({ bloodType: "O+", medicalNotes: "Asthma", address: "New" })
  })

  it("2. keeps a corrected Arabic name, loads the saved parts, and can empty a field", async () => {
    const s = await student(1, "Ahmad M", { ...nameColumnsOf({ fullName: "Ahmad M", fullNameAr: "أحمد محمد علي" }), fullName: "Ahmad M", address: "Old", currentClassRoomId: classA })
    await enrol(s.id, classA)
    const open = async () => studentFormOf((await call(studentGET, "/x", { params: { id: s.id } })).data)
    const put = (f: ReturnType<typeof studentFormOf>) => call(studentPUT, "/x", { method: "PUT", params: { id: s.id }, body: buildStudentBody(f, true) })

    // The split is never filled in by itself.
    expect(await open()).toMatchObject({ fullNameAr: "أحمد محمد علي", firstNameAr: "", familyNameAr: "" })
    await put({ ...(await open()), fullNameAr: "أحمد محمود علي" })
    expect((await open()).fullNameAr).toBe("أحمد محمود علي")
    // Parts that staff confirm are saved and come back.
    await put({ ...(await open()), firstNameAr: "أحمد", fatherNameAr: "محمود", grandfatherNameAr: "", familyNameAr: "علي" })
    expect(await open()).toMatchObject({ firstNameAr: "أحمد", fatherNameAr: "محمود", familyNameAr: "علي" })
    // Another client corrects only the full name: the old parts do not win.
    await call(studentPUT, "/x", { method: "PUT", params: { id: s.id }, body: { fullNameAr: "أحمد سالم" } })
    expect(await open()).toMatchObject({ fullNameAr: "أحمد سالم", firstNameAr: "", familyNameAr: "" })
    // Emptying the address and leaving the class.
    await put({ ...(await open()), address: "", classRoomId: "" })
    expect(await db.student.findUnique({ where: { id: s.id } })).toMatchObject({ address: null, currentClassRoomId: null })
    expect(await db.enrollment.count({ where: { studentId: s.id, status: "ACTIVE" } })).toBe(0)
  })

  it("2. proposes no split where a name holds عبد, أبو, بن or آل", () => {
    for (const name of ["أحمد عبد الله", "أحمد عبد الله يحيى", "سعيد آل سالم", "علي بن حميد", "محمد أبو يوسف", "خالد نور الدين"]) expect(proposeNameParts(name)).toBeNull()
    expect(proposeNameParts("أحمد محمد علي")).toEqual({ firstNameAr: "أحمد", fatherNameAr: "محمد", grandfatherNameAr: "", familyNameAr: "علي" })
  })
})

describe("guardians in the import", () => {
  it("3, 6, 22. staff answer for a guardian who exists; another id is refused; one answer does for a family", async () => {
    const mona = await db.guardian.create({ data: { ...searchNameOnly({ fullName: "Mona Saleh", fullNameAr: "منى صالح" }), phone: "+967 771 000 001" } })
    const stranger = await db.guardian.create({ data: { ...searchNameOnly({ fullName: "Total Stranger" }), phone: "0700000000" } })
    const file = KIDS + ",Lina Omar,,FEMALE,05/04/2012,5A,,Mona Saleh,منى صالح,Mother,0771000001,,,\n,Sami Omar,,MALE,05/04/2013,5A,,Mona Saleh,منى صالح,Mother,00967771000001,,,\n,Other Kid,,MALE,01/01/2012,5A,,New Person,,Father,0771999999,,,\n"
    const first = await run("students", file)
    // The good row comes in, the two that wait stay out.
    expect(first.t.data.counts).toEqual({ new: 1, exists: 0, faults: 0, undecided: 2 })
    expect(first.c.status).toBe(201)
    expect(await db.student.count({ where: { fullName: { in: ["Lina Omar", "Sami Omar"] } } })).toBe(0)

    const t = await trial("students", file)
    const q = t.data.rows.find((r) => r.line === 2)!.guardians![0]
    expect(q.matches).toMatchObject([{ id: mona.id, sameName: true, hasLogin: false, blocked: false }])
    expect(t.data.rows.find((r) => r.line === 3)!.guardians![0].key).toBe(q.key)
    const wrong = await trial("students", file, { guardian: { [q.key]: `same:${stranger.id}` } })
    expect(wrong.data.rows.find((r) => r.line === 2)!.faults[0].code).toBe("CHOICE")

    const done = await run("students", file, { guardian: { [q.key]: `same:${mona.id}` } })
    expect(done.c.status).toBe(201)
    expect(await db.studentGuardian.count({ where: { guardianId: mona.id } })).toBe(2)
    expect(await db.guardian.count({ where: { fullName: "Mona Saleh" } })).toBe(1)
  })

  it("4. a blocked guardian cannot come back under another spelling; another family is not refused", async () => {
    const kid = await student(50, "Blocked Kid")
    const father = await db.guardian.create({ data: { ...searchNameOnly({ fullName: "Mohammed Ali Hassan", fullNameAr: "محمد علي حسن" }), phone: "0773333333" } })
    await db.studentGuardian.create({ data: { studentId: kid.id, guardianId: father.id, accessBlocked: true } })
    for (const who of ["Someone,,Father,0773333333", "Someone,,Father,+967773333333", "Someone,,Father,00967773333333", "Muhammad Aly Hasan,محمد علي حسن,Father,0774444444", "Mr Mohammed Ali Hassan,,Father,0774444445", "Mohammed Hassan,,Father,0774444446"]) {
      const t = await trial("guardians", `${GUARDIANS}REV-50,${who},\n`)
      expect([who, t.data.counts.faults, t.data.rows[0].faults[0]?.code]).toEqual([who, 1, "BLOCKED"])
    }
    // No choice lifts it.
    const q = `967773333333|someone|`
    expect((await trial("guardians", `${GUARDIANS}REV-50,Someone,,Father,0773333333,\n`, { guardian: { [q]: `same:${father.id}` } })).data.counts.faults).toBe(1)
    // A new row for the same child, called another child: still refused.
    const day = DAY.toISOString().slice(0, 10)
    expect((await trial("students", `${KIDS}OWN-1,Blocked Kid,,MALE,${day},,,Any Name,,Father,0773333333,,,\n`, { row: { 2: "new" } })).data.rows[0].faults[0].code).toBe("BLOCKED")
    // Another family whose father has the same first two names is fine.
    expect((await trial("students", `${KIDS},Unrelated Child,,MALE,09/09/2013,5A,,Mohammed Ali Nasser,,Father,0775555555,,,\n`)).data.counts.new).toBe(1)
  })

  it("5. the guardians kind never links a person by itself, and never makes a second main guardian", async () => {
    await student(51, "Kid For Aunt")
    const aunt = await db.guardian.create({ data: { ...searchNameOnly({ fullName: "Aunt Huda" }), phone: "0776000001" } })
    const file = `${GUARDIANS}REV-51,Aunt Huda,,Other,0776000001,\nREV-51,Uncle Said,,Other,0776000002,\n`
    const t = await trial("guardians", file)
    expect(t.data.counts).toEqual({ new: 1, exists: 0, faults: 0, undecided: 1 })
    const key = t.data.rows[0].guardians![0].key
    const done = await run("guardians", file, { guardian: { [key]: `same:${aunt.id}` } })
    expect(done.c.status).toBe(201)
    const links = await db.studentGuardian.findMany({ where: { student: { studentNo: "REV-51" } } })
    expect(links).toHaveLength(2)
    expect(links.filter((l) => l.isPrimary)).toHaveLength(1)
    expect((await trial("guardians", file)).data.counts.exists).toBe(2)
  })

  it("20. keeps the relationship, both guardians, a repaired phone, and refuses a guardian without a phone", async () => {
    const { t, c } = await run("students", `${KIDS},Ali Naji,علي ناجي,MALE,05/04/2011,5A,Aden,Hana Naji,,أم,771000777,Omar Naji,Father,0771000778\n`)
    expect(c.status).toBe(201)
    expect(t.data.rows[0].remarks.map((r) => r.code)).toContain("PHONE_ZERO")
    const s = await db.student.findFirstOrThrow({ where: { fullName: "Ali Naji" }, include: { guardians: { include: { guardian: true }, orderBy: { isPrimary: "desc" } } } })
    expect(s.guardians.map((g) => [g.guardian.relationship, g.guardian.phone, g.isPrimary, g.custody])).toEqual([["MOTHER", "0771000777", true, "NONE"], ["FATHER", "0771000778", false, "NONE"]])
    const bad = await trial("students", `${KIDS},No Phone,,MALE,05/04/2010,5A,,Dad Y,,Father,,,,\n`)
    expect(bad.data.rows[0].faults[0].code).toBe("GUARDIAN_NO_PHONE")
  })
})

describe("staff", () => {
  const H = "Staff number,Name,Name arabic,Gender,Position,Teacher,Start date,Phone,Email,Qualification,Subject\n"
  it("7. keeps every column, refuses wrong ones, and does not double anybody", async () => {
    const file = H + "T-77,Huda Salem,هدى سالم,FEMALE,Teacher,نعم,01/09/2026,771234567,huda@x.test,BA,Math\n,Adel Noor,,M,Guard,no,01/09/2026,0771234568,,,\n"
    expect((await run("staff", file)).c.status).toBe(201)
    expect(await db.employee.findUnique({ where: { employeeNo: "T-77" } })).toMatchObject({ gender: "FEMALE", isTeacher: true, phone: "0771234567", email: "huda@x.test", qualification: "BA", specialization: "Math", userId: null })
    const again = await run("staff", file)
    expect(again.t.data.counts).toEqual({ new: 0, exists: 2, faults: 0, undecided: 0 })
    expect([again.c.status, again.c.error?.code]).toEqual([409, "NOTHING_NEW"])
    const bad = await trial("staff", H + "T-78,Bad Row,,DOG,Teacher,maybe,31/09/2026,12,nomail,BA,Math\n")
    expect(bad.data.rows[0].faults.map((f) => f.column)).toEqual(["gender", "isTeacher", "hireDate", "phone", "email"])
    // The same name with nothing else in common is a question.
    expect((await trial("staff", H + ",Huda Salem,,F,Nurse,no,01/10/2026,0779999999,,,\n")).data.counts.undecided).toBe(1)
  })
})

describe("the file", () => {
  it("8. faults stop the import until staff choose the good rows", async () => {
    const file = "Grade number,Section,Capacity\n5,B,30\n5,C,3\n"
    const before = await jobs()
    const no = await run("classes", file)
    expect([no.c.status, no.c.error?.code]).toEqual([409, "HAS_FAULTS"])
    expect([await jobs(), await db.classRoom.count({ where: { section: "B" } })]).toEqual([before, 0])
    expect((await run("classes", file, {}, true)).c.status).toBe(201)
    expect(await db.classRoom.count({ where: { section: { in: ["B", "C"] } } })).toBe(1)
  })

  it("12. a file of 2 MB becomes base64, and a workbook is named", async () => {
    const bytes = new Uint8Array(2 * 1024 * 1024).map((_, i) => i % 251)
    expect(Buffer.from(toBase64(bytes), "base64").equals(Buffer.from(bytes))).toBe(true)
    const res = await call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: buildTrialBody({ bytes: new Uint8Array([0x50, 0x4b, 3, 4, 20, 0]), text: "" }, {}) })
    expect([res.status, res.error?.details]).toEqual([422, { reason: "NOT_TEXT" }])
  })

  it("17, 18. everything that cannot be saved is a fault with its line, and a refused import leaves no entry", async () => {
    const before = await jobs()
    const kids = await trial("students", `${KIDS},,بلا اسم,MALE,05/04/2013,5A,,,,,,,,\nS-9,Adam One,,MALE,05/04/2013,5A,,,,,,,,\nS-9,Badr Two,,MALE,06/04/2013,5A,,,,,,,,\n,Born Later,,MALE,05/04/2090,5A,,,,,,,,\n`)
    expect(kids.data.rows.map((r) => [r.line, r.faults[0]?.code, r.faults[0]?.params])).toEqual([[2, "EMPTY", {}], [3, undefined, undefined], [4, "NUMBER_TWICE", { line: 3 }], [5, "DATE_RANGE", {}]])
    const parts = await trial("students", "Name,First name arabic,Gender,Date of birth,Class\nSami X,سامي,MALE,05/04/2013,5A\n")
    expect([parts.status, parts.data.rows[0].faults[0].code]).toEqual([200, "PARTS"])
    expect((await trial("classes", "Grade number,Section,Capacity\n5,D,30\n5,d,30\n")).data.rows[1].faults[0]).toMatchObject({ code: "TWICE", params: { line: 2 } })
    const fee = "Code,Name,Name arabic,Frequency,Grade number,School year,Amount\n"
    expect((await trial("fees", `${fee}BUS,Bus,باص,MONTHLY,5,,100\nBUS,Bus,باص,MONTHLY,5,,120\nBUS,Bus,باص,ANNUAL,5,,120\n`)).data.rows.map((r) => r.faults[0]?.code)).toEqual([undefined, "TWICE", "OTHER_FEE_IN_FILE"])
    // A stale screen: refused, and still no entry.
    const stale = await call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: buildImportBody(src("Grade number,Section,Capacity\n5,Q,30\n"), {}, { new: 7, exists: 0, faults: 0, undecided: 0 }, false) })
    expect([stale.status, stale.error?.code, await jobs()]).toEqual([409, "CHANGED", before])
  })

  it("19. fees go to the year that the file names", async () => {
    const next = await db.academicYear.create({ data: { schoolId, name: "2027-2028", nameAr: "2027-2028", startDate: new Date("2027-09-01"), endDate: new Date("2028-06-30") } })
    const fee = "Code,Name,Name arabic,Frequency,Grade number,School year,Amount\n"
    expect((await trial("fees", `${fee}TUI,Tuition,رسوم,ANNUAL,5,2050-2051,1000\n`)).data.rows[0].faults[0].code).toBe("NO_YEAR")
    expect((await run("fees", `${fee}TUI,Tuition,رسوم,سنوي,5,2027-2028,1000\n`)).c.status).toBe(201)
    expect(await db.feeStructure.findFirst({ where: { feeType: { code: "TUI" } } })).toMatchObject({ academicYearId: next.id, amount: 1000 })
  })

  it("a class that is short of seats names how many, and a row without a class is counted", async () => {
    await room("S", 2)
    const t = await trial("students", `${KIDS},Seat One,,M,05/04/2014,5-S,,,,,,,,\n,Seat Two,,M,05/04/2014,5S,,,,,,,,\n,Seat Three,,M,05/04/2014,الصف 5 - S,,,,,,,,\n,Seat Four,,M,05/04/2014,,,,,,,,,\n`)
    expect(t.data.counts).toEqual({ new: 3, exists: 0, faults: 1, undecided: 0 })
    expect([t.data.seats[0].missing, t.data.withoutClass]).toEqual([1, 1])
  })

  it("the guardians' permission is asked for in both languages, and a past import shows only to its kind", async () => {
    await signInAs("ACCOUNTANT")
    expect((await trial("students", "الاسم (بالإنجليزية),الجنس,تاريخ الميلاد,الفصل,هاتف ولي الأمر\nA B,ذكر,1/1/2014,5A,0771\n")).status).toBe(403)
    const list = await call(importGET, "/x", { params: { kind: "fees" } })
    expect(new Set(list.data.items.map((j: { kind: string }) => j.kind))).toEqual(new Set(["fees"]))
  })
})

describe("taking back", () => {
  it("9. a child whose details staff corrected stays, with guardian and place; a changed class stays", async () => {
    const { c } = await run("students", `${KIDS},Karim Said Omar,كريم سعيد عمر,MALE,03/03/2013,5A,Old street,Said Dad,,Father,0777777771,,,\n,Basel Fresh,,MALE,03/03/2013,5A,,Fresh Dad,,Father,0777777772,,,\n`)
    const karim = await db.student.findFirstOrThrow({ where: { fullName: "Karim Said Omar" } })
    await call(studentPUT, "/x", { method: "PUT", params: { id: karim.id }, body: { address: "New street" } })
    const p = (await preview(c.data.importNo)).data
    expect(p.stay.map((r: { model: string; code: string }) => [r.model, r.code]).sort()).toEqual([["Enrollment", "WITH_OTHER"], ["Guardian", "WITH_OTHER"], ["Student", "CHANGED"], ["StudentGuardian", "WITH_OTHER"]])
    expect(p.go).toHaveLength(4)
    expect(JSON.stringify(p)).not.toMatch(/Karim|Basel/)
    expect((await back(c.data.importNo)).data).toMatchObject({ status: "PARTLY_TAKEN_BACK", go: 4, stay: 4 })
    expect(await db.student.count({ where: { fullName: { in: ["Karim Said Omar", "Basel Fresh"] } } })).toBe(1)

    const cls = (await run("classes", "Grade number,Section,Capacity\n5,Z,30\n")).c.data.importNo
    await db.classRoom.updateMany({ where: { section: "Z" }, data: { capacity: 12 } })
    expect((await preview(cls)).data.stay).toHaveLength(1)
    // Nothing can go: refused, and the import stays open for later.
    expect((await back(cls)).error?.code).toBe("NOTHING_TO_TAKE_BACK")
  })

  it("9. a guardian with a login keeps the child's link, and a login on the child keeps the child", async () => {
    const { c } = await run("students", `${KIDS},Login Kid,,MALE,03/03/2012,5A,,Login Dad,,Father,0777777773,,,\n`)
    const parent = await signInAs("PARENT")
    await signInAs("SCHOOL_ADMIN", admin)
    await db.guardian.updateMany({ where: { fullName: "Login Dad" }, data: { userId: parent } })
    const p = (await preview(c.data.importNo)).data
    expect(p.stay.map((r: { model: string; code: string }) => [r.model, r.code])).toEqual([["Guardian", "LOGIN"]])
    const kid = await signInAs("STUDENT")
    await signInAs("SCHOOL_ADMIN", admin)
    await db.student.updateMany({ where: { fullName: "Login Kid" }, data: { userId: kid } })
    expect((await preview(c.data.importNo)).data.go).toHaveLength(0)
  })

  it("10. guardians of children who were there go, with their link; the child stays", async () => {
    await student(60, "Old Kid")
    const { c } = await run("guardians", `${GUARDIANS}REV-60,Fresh Aunt,,Other,0776666666,\n`)
    expect((await back(c.data.importNo)).data).toMatchObject({ status: "TAKEN_BACK", go: 2, stay: 0 })
    expect([await db.guardian.count({ where: { fullName: "Fresh Aunt" } }), await db.student.count({ where: { studentNo: "REV-60" } })]).toEqual([0, 1])
  })

  it("23. fees take their fee type with them, unless an invoice uses it", async () => {
    const fee = (how: string) => `Code,Name,Name arabic,Frequency,Grade number,Amount\nNEW,New,جديد,${how},5,50\n`
    const first = (await run("fees", fee("ANNUAL"))).c.data.importNo
    expect((await back(first)).data.status).toBe("TAKEN_BACK")
    expect(await db.feeType.count({ where: { code: "NEW" } })).toBe(0)
    const second = (await run("fees", fee("MONTHLY"))).c.data.importNo
    const type = await db.feeType.findFirstOrThrow({ where: { code: "NEW" } })
    expect(type.frequency).toBe("MONTHLY")
    const payer = await student(61, "Paying Kid")
    await enrol(payer.id, classA)
    await db.invoice.create({ data: { schoolId, studentId: payer.id, invoiceNo: "INV-REV-1", subtotal: 50, total: 50, items: { create: { feeTypeId: type.id, description: "New", quantity: 1, unitAmount: 50, amount: 50 } } } })
    expect((await preview(second)).data.stay).toHaveLength(2)
  })

  it("11. 400 children are taken back in seconds", async () => {
    await room("L", 60)
    const word = (i: number) => String.fromCharCode(97 + (i % 26), 97 + (Math.floor(i / 26) % 26))
    const rows = Array.from({ length: 400 }, (_, i) => `,Kid${word(i)} Many,,MALE,05/04/2014,,,Dad${word(i)} Many,,Father,0772${100000 + i},,,`)
    const { c } = await run("students", KIDS + rows.join("\n") + "\n")
    expect(c.status).toBe(201)
    const start = Date.now()
    expect((await back(c.data.importNo)).data).toMatchObject({ status: "TAKEN_BACK", go: 1200 })
    expect(Date.now() - start).toBeLessThan(20_000)
  })
})

describe("seats", () => {
  it("13. only somebody who manages classes goes over the capacity, in all five places, and it is logged", async () => {
    const full = await room("F", 1)
    const one = await student(70, "F One", { currentClassRoomId: full.id })
    await enrol(one.id, full.id)
    const two = await student(71, "F Two")
    const three = await student(72, "F Three", { status: "SUSPENDED", currentClassRoomId: full.id })
    const year2 = await db.academicYear.create({ data: { schoolId, name: "2028-2029", nameAr: "2028-2029", startDate: new Date("2028-09-01"), endDate: new Date("2029-06-30") } })
    const to = await room("T", 0, { academicYearId: year2.id })
    const app = (n: number) => db.admissionApplication.create({ data: { schoolId, applicationNo: `FAYA-ADM-07${n}`, ...nameColumnsOf({ fullName: `App Kid ${n}` }), fullName: `App Kid ${n}`, gender: "MALE", dateOfBirth: DAY, parentName: "App Dad", parentPhone: `07788888${n}`, status: "APPROVED", targetGradeLevelId: grade5 } })
    const [app1, app2] = [await app(10), await app(11)]
    const over = { overCapacity: true }
    const tries = (appId: string) => [
      () => call(studentsPOST, "/x", { method: "POST", body: { fullName: "Over New", gender: "MALE", dateOfBirth: "2014-01-01", classRoomId: full.id, ...over } }),
      () => call(studentPUT, "/x", { method: "PUT", params: { id: two.id }, body: { classRoomId: full.id, ...over } }),
      () => call(statusPATCH, "/x", { method: "PATCH", params: { id: three.id }, body: { status: "ACTIVE", ...over } }),
      () => call(enrollPOST, "/x", { method: "POST", params: { id: appId }, body: { classRoomId: full.id, guardianRelationship: "FATHER", ...over } }),
      () => call(promotePOST, "/x", { method: "POST", body: { sourceYearId: yearId, targetYearId: year2.id, mappings: [{ fromClassId: full.id, toClassId: to.id }], dryRun: false, minAttendancePct: 0, studentIds: [one.id], reviews: [{ studentId: one.id, decision: "PROMOTE" }], ...over } }),
    ]
    await signInAs("ADMISSION_OFFICER", officer)
    for (const attempt of tries(app1.id)) {
      const r = await attempt()
      expect([r.status, r.error?.code]).toEqual([409, "CLASS_FULL"])
    }
    expect(await db.enrollment.count({ where: { classRoomId: { in: [full.id, to.id] } } })).toBe(1)
    await signInAs("SCHOOL_ADMIN", admin)
    for (const attempt of tries(app2.id)) expect((await attempt()).status).toBeLessThan(300)
    const logged = await db.auditLog.findMany({ where: { userId: admin, meta: { contains: "overCapacity" } } })
    expect(logged).toHaveLength(5)
    // 14: without the word, a full class is an answer and not an error 500.
    const plain = await call(enrollPOST, "/x", { method: "POST", params: { id: app1.id }, body: { classRoomId: full.id, guardianRelationship: "FATHER" } })
    expect([plain.status, plain.error?.code, (plain.error?.details as { capacity: number }).capacity]).toEqual([409, "CLASS_FULL", 1])
  })

  it("15. one seat and four approvals at the same moment: one gets it", async () => {
    const grade = await db.gradeLevel.create({ data: { schoolId, name: "G7", nameAr: "G7", level: 7 } })
    await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: grade.id, name: "7", nameAr: "7", section: "A", capacity: 1 } })
    const apps = []
    for (const n of [1, 2, 3, 4]) apps.push(await db.admissionApplication.create({ data: { schoolId, applicationNo: `FAYA-ADM-080${n}`, ...nameColumnsOf({ fullName: `Race ${n}` }), fullName: `Race ${n}`, gender: "MALE", dateOfBirth: DAY, parentName: "x y", parentPhone: `077999990${n}`, status: "UNDER_REVIEW", targetGradeLevelId: grade.id } }))
    const all = await Promise.all(apps.map((a) => call(admissionPATCH, "/x", { method: "PATCH", params: { id: a.id }, body: { status: "APPROVED" } })))
    expect(all.map((r) => r.status).sort()).toEqual([200, 409, 409, 409])
    expect(new Set(all.filter((r) => r.status === 409).map((r) => r.error?.code))).toEqual(new Set(["GRADE_FULL"]))
  })
})

describe("names and the screen", () => {
  const found = async (handler: Parameters<typeof call>[0], q: string) => (await call(handler, `/x?search=${encodeURIComponent(q)}`)).data.items.length

  it("16. a renamed teacher, an added guardian and the guardian of an enrolment can all be found", async () => {
    const t = await call(staffPOST, "/x", { method: "POST", body: { fullName: "Old Name", fullNameAr: "قديم", position: "Teacher", hireDate: "2026-09-01", isTeacher: true, status: "ACTIVE" } })
    await call(staffPUT, "/x", { method: "PUT", params: { id: t.data.id }, body: { fullNameAr: "عمر يحيى" } })
    expect([await found(staffGET, "يحيي"), await found(staffGET, "قديم"), await found(staffGET, "old")]).toEqual([1, 0, 1])
    const s = await student(80, "Kid Eighty")
    await call(guardiansPOST, "/x", { method: "POST", params: { id: s.id }, body: { fullName: "Added Dad", phone: "0771010101" } })
    expect(await db.guardian.findFirst({ where: { fullName: "Added Dad" } })).toMatchObject({ searchName: "added dad addeddad" })
    expect(await db.guardian.findFirst({ where: { fullName: "App Dad" } })).toMatchObject({ searchName: "app dad appdad" })
  })

  it("25. numbers start at 0001 and are found with Arabic digits and small letters", async () => {
    const all = await db.student.findMany({ where: { studentNo: { startsWith: "FAYA-STU-" } }, select: { studentNo: true }, orderBy: { studentNo: "asc" } })
    expect(all[0].studentNo).toBe("FAYA-STU-0001")
    expect(await found(studentsGET, "FAYA-STU-٠٠٠١")).toBe(1)
    expect(await found(studentsGET, "faya-stu-0001")).toBe(1)
  })

  it("24. faults, differences and reasons read in Arabic, a date shows its month, and the download keeps a formula as text", async () => {
    const t = await trial("classes", "Grade number,Section,Capacity\n5,A,30\n5,=1+1+1,30\n99,X,30\n")
    expect(noteText(t.data.rows[0].differs[0], "ar")).toBe("السعة: 60 ← 30")
    expect(noteText(t.data.rows[2].faults[0], "ar")).toMatch(/^رقم الصف: يجب أن يكون/)
    expect(previewCell("05/04/2013", "dateOfBirth", "en")).toBe("5 April 2013")
    expect(previewCell("05/04/2013", "section", "en")).toBe("05/04/2013")
    expect(stayText({ model: "Student", recordId: "x", label: "1", canGo: false, code: "USED", uses: [{ model: "AttendanceRecord", count: 3 }], reason: "" }, "ar")).toBe("مستخدم في: الحضور (3)")
    const csv = faultsCsv([{ line: 2, status: "fault", faults: [{ line: 2, column: "className", code: "NO_CLASS_NAMED", params: { value: "x" }, message: "" }], differs: [], remarks: [] }], "en", ["=1+1", "Column", "Fault"])
    expect(csv).toContain("'=1+1,Column,Fault\r\n2,Class,")
  })
})

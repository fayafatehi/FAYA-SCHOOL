/**
 * T1 — names, search and numbers.
 *
 * The folding table: two spellings of the same name must fold to the same
 * string; the must-NOT-match pairs must stay different. The folded search
 * runs against a real database on every surface that searches a person
 * (students, admissions, staff, finance, users, hr/salaries, message
 * targets). Numbers: a school's own number ahead of the count can no longer
 * break "new student" — five creations at once answer five DIFFERENT
 * numbers, each the highest existing + 1.
 *
 * The source-reading test at the end fails when a route or the seed writes a
 * name to one of the five people models without going through
 * nameColumnsOf/requiredNameColumns — searchName can then never miss a row.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { DAY, call } from "./helpers/school"
import { POST as studentsPOST } from "@/app/api/v1/students/route"
import { GET as studentsGET } from "@/app/api/v1/students/route"
import { GET as admissionsGET } from "@/app/api/v1/admissions/route"
import { GET as staffGET } from "@/app/api/v1/staff/route"
import { GET as financeGET } from "@/app/api/v1/finance/route"
import { GET as usersGET } from "@/app/api/v1/users/route"
import { GET as salariesGET } from "@/app/api/v1/hr/salaries/route"
import { GET as targetsGET } from "@/app/api/v1/messages/review/targets/route"
import { foldName, searchWords, nameColumnsOf, requiredNameColumns, searchNameOnly, proposeNameParts, searchNameFilter } from "@/lib/name-search"
import { numberTail } from "@/lib/next-number"
import { buildStudentBody } from "@/components/app/students-client"
import { readdirSync, readFileSync } from "node:fs"

jest.setTimeout(240_000)

// ---------------------------------------------------------------- the folding table
const MATCH: [string, string][] = [
  ["أحمد", "احمد"],
  ["أَحْمَد", "احمد"],
  ["يحيي", "يحيى"],
  ["محيي", "محيى"],
  ["خديجة", "خديجه"],
  ["عمر", "عُمَر"],
  ["Omar", "omar"],
  ["OMAR ALI", "omar ali"],
  ["محمدّ", "محمد"], // shadda
  ["مــــد", "مد"], // tatweel
  ["ٱحمد", "احمد"], // alef wasla
  ["إبراهيم", "ابراهيم"],
  ["آمنة", "امنه"],
  ["ؤاسل", "واسل"],
  ["ئمان", "يمان"],
  ["ءامن", "امن"], // lone hamza dropped
  ["علياء", "عليا"], // the hamza seat drops with the lone-ء rule
  ["٣٤٥", "345"],
  ["٠١٢", "012"],
  ["علي   محمد", "علي محمد"], // several spaces
  ["مُحَمَّد بن علي", "محمد بن علي"],
  ["Omar  Ali", "omar ali"],
]

const NOT_MATCH: [string, string][] = [
  ["احمد", "امد"], // a letter may not vanish (no double-letter folding)
  ["عمر", "عمار"],
  ["محمد", "محمدة"],
  ["سالم", "سالمان"],
  ["omar", "omars"],
]

describe("T1 — foldName", () => {
  for (const [a, b] of MATCH) {
    it(`folds "${a}" and "${b}" together`, () => {
      expect(foldName(a)).toBe(foldName(b))
    })
  }
  for (const [a, b] of NOT_MATCH) {
    it(`keeps "${a}" and "${b}" apart`, () => {
      expect(foldName(a)).not.toBe(foldName(b))
    })
  }

  it("splits a typed search into words", () => {
    expect(searchWords("علي  احمد")).toEqual(["علي", "احمد"])
    expect(searchWords("  ")).toEqual([])
  })

  it("searchName carries the folded names and the same without spaces", () => {
    const cols = nameColumnsOf({ fullName: "Omar Ali", fullNameAr: "أحمد محمد علي" })
    expect(cols.searchName).toContain("omar ali")
    expect(cols.searchName).toContain("احمد محمد علي")
    expect(cols.searchName).toContain("omarali")
    expect(cols.searchName).toContain("احمدمحمدعلي")
  })

  it("with parts given, first and family are required and fullNameAr is built from them", () => {
    const cols = nameColumnsOf({ fullName: "Omar Ali", firstNameAr: "أحمد", fatherNameAr: "محمد", grandfatherNameAr: "صالح", familyNameAr: "ال يحيى" })
    expect(cols.fullNameAr).toBe("أحمد محمد صالح ال يحيى")
    expect(cols.firstNameAr).toBe("أحمد")
    expect(() => nameColumnsOf({ fullName: "X", fatherNameAr: "محمد" })).toThrow(/first and the family/)
  })

  it("the split proposal refuses names with عبد, أبو, بن or آل at the start, and anything longer than four words", () => {
    expect(proposeNameParts("أحمد محمد صالح اليحيى")).toEqual({ firstNameAr: "أحمد", fatherNameAr: "محمد", grandfatherNameAr: "صالح", familyNameAr: "اليحيى" })
    expect(proposeNameParts("عبد الله يحيى")).toBeNull()
    expect(proposeNameParts("أبو بكر الصديق")).toBeNull()
    expect(proposeNameParts("بن حميد")).toBeNull()
    expect(proposeNameParts("آل سالم")).toBeNull()
    expect(proposeNameParts("أحمد محمد صالح عبد الله اليحيى")).toBeNull()
    expect(proposeNameParts("")).toBeNull()
  })

  it("numbers: the tail is read as a number (9999, then 10000)", async () => {
    expect(numberTail("FAYA-STU-9999", "FAYA-STU-")).toBe(9999)
    const fake = {
      student: { findMany: async () => [{ studentNo: "FAYA-STU-9999" }, { studentNo: "FAYA-STU-0003" }] },
    } as never
    const { nextStudentNo } = await import("@/lib/next-number")
    await expect(nextStudentNo(fake)).resolves.toBe("FAYA-STU-10000")
  })
})

// ---------------------------------------------------------------- against a real database
jest.setTimeout(240_000)

describe("T1 — the folded search on every surface", () => {
  let studentAhmad = ""
  let studentOmar = ""

  beforeAll(async () => {
    createTestDatabase()
    await db.school.create({ data: { id: "school", name: "Name school", nameAr: "Name school", code: "N" } })
    const year = await db.academicYear.create({ data: { schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
    const grade = await db.gradeLevel.create({ data: { schoolId: "school", name: "G", nameAr: "G", level: 1 } })
    const room = await db.classRoom.create({ data: { schoolId: "school", academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
    await signInAs("SCHOOL_ADMIN")
    // The student from the fault report: Arabic full name + English name.
    const ahmad = await db.student.create({
      data: {
        schoolId: "school",
        studentNo: "FAYA-STU-0001",
        currentClassRoomId: room.id,
        ...requiredNameColumns({ fullName: "Omar Ali", fullNameAr: "أحمد عبد الله يحيى" }),
        gender: "MALE",
        dateOfBirth: DAY,
      },
    })
    studentAhmad = ahmad.id
    const omar = await db.student.create({
      data: {
        schoolId: "school",
        studentNo: "FAYA-STU-0002",
        currentClassRoomId: room.id,
        ...requiredNameColumns({ fullName: "Omar Zaid", fullNameAr: "عمر زيد" }),
        gender: "MALE",
        dateOfBirth: DAY,
      },
    })
    studentOmar = omar.id
    void studentOmar
    // Staff, users, admissions, an invoice for the finance search, salaries.
    await db.employee.create({ data: { schoolId: "school", employeeNo: "FAYA-EMP-0001", ...searchNameOnly({ fullName: "Fuad Nasser", fullNameAr: "فؤاد ناصر" }), position: "Teacher", hireDate: DAY } })
    await db.user.create({ data: { email: "t1@x.y", passwordHash: "x", ...searchNameOnly({ fullName: "Salma Yahya", fullNameAr: "سلمى يحيى" }) } })
    await db.admissionApplication.create({ data: { schoolId: "school", applicationNo: "FAYA-ADM-0001", ...requiredNameColumns({ fullName: "Yousef Ahmad", fullNameAr: "يوسف احمد" }), gender: "MALE", dateOfBirth: DAY, parentName: "Story Parent", parentPhone: "+967700000001" } })
    await db.invoice.create({ data: { schoolId: "school", studentId: studentAhmad, invoiceNo: "INV-N-1", subtotal: 100, total: 100 } })
    await db.employee.update({ where: { id: (await db.employee.findFirstOrThrow()).id }, data: { isTeacher: true } })
  })

  afterAll(async () => {
    await db.$disconnect()
    removeTestDatabase()
  })

  it("students: احمد, يحيي, عبدالله and احمد يحيى find the child; يحيي احمد finds him in any order", async () => {
    for (const q of ["احمد", "يحيي", "عبدالله", "احمد يحيى", "يحيي احمد", "omar", "OMAR"]) {
      const res = await call(studentsGET, `/x?search=${encodeURIComponent(q)}`)
      expect(res.status).toBe(200)
      if (res.data.items.length === 0) console.log("EMPTY_SEARCH:", q)
      const names = res.data.items.map((i: { studentNo: string }) => i.studentNo)
      expect(names).toContain("FAYA-STU-0001")
    }
    // يحيى (with ى) finds him too, and the English "Omar Ali" as one phrase.
    const res2 = await call(studentsGET, `/x?search=${encodeURIComponent("يحيى")}`)
    expect(res2.data.items.map((i: { studentNo: string }) => i.studentNo)).toContain("FAYA-STU-0001")
  })

  it("the task's example: علي احمد finds أحمد محمد علي (any word order)", async () => {
    await db.student.create({
      data: {
        schoolId: "school",
        studentNo: "FAYA-STU-0099",
        ...requiredNameColumns({ fullName: "Ali Omar", fullNameAr: "أحمد محمد علي" }),
        gender: "MALE",
        dateOfBirth: DAY,
      },
    })
    const res = await call(studentsGET, "/x?search=" + encodeURIComponent("علي احمد"))
    expect(res.data.items.map((i: { studentNo: string }) => i.studentNo)).toContain("FAYA-STU-0099")
  })

  it("students: a word that is not there finds nobody (must-NOT-match)", async () => {
    const res = await call(studentsGET, `/x?search=${encodeURIComponent("امد")}`)
    expect(res.data.items.map((i: { studentNo: string }) => i.studentNo)).not.toContain("FAYA-STU-0001")
  })

  it("admissions finds يوسف احمد by احمد; staff finds فؤاد ناصر by fuad; users finds سلمى يحيى by يحيي", async () => {
    const adm = await call(admissionsGET, "/x?search=" + encodeURIComponent("احمد"))
    expect(JSON.stringify(adm.data)).toContain("FAYA-ADM-0001")
    const staff = await call(staffGET, "/x?search=" + encodeURIComponent("fuad"))
    expect(JSON.stringify(staff.data)).toContain("FAYA-EMP-0001")
    const users = await call(usersGET, "/x?search=" + encodeURIComponent("يحيي"))
    expect(JSON.stringify(users.data)).toContain("t1@x.y")
  })

  it("finance (by student) finds the invoice by the folded student name", async () => {
    const res = await call(financeGET, "/x?search=" + encodeURIComponent("احمد"))
    expect(JSON.stringify(res.data)).toContain("INV-N-1")
  })

  it("hr/salaries finds the employee by the folded name", async () => {
    const res = await call(salariesGET, "/x?search=" + encodeURIComponent("ناصر"))
    expect(JSON.stringify(res.data)).toContain("FAYA-EMP-0001")
  })

  it("message review targets find the user by يحيي", async () => {
    const res = await call(targetsGET, "/x?search=" + encodeURIComponent("يحيي"))
    // The targets answer carries the display name the picker shows.
    expect(JSON.stringify(res.data)).toContain("سلمى يحيى")
  })

  it("five new students at once after a school's own number ahead of the count: five different numbers", async () => {
    // A school's own number far ahead of the count: FAYA-STU-0007 with only
    // two students. The old "count + 1" answered 409 for ever.
    await db.student.create({ data: { schoolId: "school", studentNo: "FAYA-STU-0007", ...requiredNameColumns({ fullName: "Own Number Child" }), gender: "MALE", dateOfBirth: DAY } })
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        call(studentsPOST, "/x", {
          method: "POST",
          // Exactly the body the screen builds.
          body: buildStudentBody({ fullName: `Batch Child ${i + 1}`, fullNameAr: "", firstNameAr: "", fatherNameAr: "", grandfatherNameAr: "", familyNameAr: "", gender: "MALE", dateOfBirth: "2015-05-04", nationality: "", address: "", status: "ACTIVE", classRoomId: "" }),
        })
      )
    )
    for (const r of results) expect(r.status).toBe(201)
    const numbers = results.map((r) => r.data.studentNo as string)
    expect(new Set(numbers).size).toBe(5)
    // All five sit ABOVE the school's own number, in order.
    const tails = numbers.map((n) => numberTail(n, "FAYA-STU-")!).sort((a, b) => a - b)
    expect(tails[0]).toBeGreaterThan(7)
    expect(tails).toEqual([tails[0], tails[0] + 1, tails[0] + 2, tails[0] + 3, tails[0] + 4])
  })
})

// ---------------------------------------------------------------- the source-reading test
describe("T1 — every name write goes through the one function", () => {
  const MODELS = ["student", "guardian", "employee", "user", "admissionApplication"]

  it("nothing in src or the seed writes a name to the five models without the one function", () => {
    const offenders: string[] = []
    const files: string[] = ["prisma/seed.ts"]
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(`${dir}/${e.name}`)
        else if (/\.tsx?$/.test(e.name)) files.push(`${dir}/${e.name}`)
      }
    }
    walk("src")
    // What a writing call holds: everything between its brackets.
    const callAt = (text: string, open: number) => {
      let depth = 0
      for (let i = open; i < text.length; i++) {
        if (text[i] === "(") depth++
        else if (text[i] === ")" && --depth === 0) return text.slice(open, i)
      }
      return text.slice(open)
    }
    let writers = 0
    for (const file of files) {
      const text = readFileSync(file, "utf8")
      const helper = /nameColumnsOf|requiredNameColumns|searchNameOnly/
      for (const w of text.matchAll(new RegExp(`\\b(?:${MODELS.join("|")})\\.(?:create|createMany|update|updateMany|upsert)\\(`, "g"))) {
        const call = callAt(text, w.index! + w[0].length - 1)
        writers++
        // Names written in the call itself, or a data object that the file
        // fills with names, or a guardian made inside a student.
        const inside = /\bfullName(Ar)?\s*[:,]/.test(call.replace(/select:\s*\{[^}]*\}/g, ""))
        const viaData = /\bdata\b\s*[,}]/.test(call) && /data\.fullName|"fullName"/.test(text)
        if ((inside && !helper.test(call) && !/searchName: names\.searchName/.test(call)) || (viaData && !helper.test(text))) offenders.push(`${file}: ${w[0]}`)
        const nested = /guardian:\s*\{\s*create:\s*\{([\s\S]*?)\}/.exec(call)
        if (nested && /fullName:/.test(nested[1]) && !helper.test(nested[1])) offenders.push(`${file}: a guardian inside ${w[0]}`)
      }
    }
    expect(offenders).toEqual([])
    expect(writers).toBeGreaterThan(20)
  })

  it("the folded filter answers the same for a folded query and a folded stored name", () => {
    const filter = searchNameFilter("علي احمد")
    expect(filter).toEqual({ AND: [{ searchName: { contains: "علي" } }, { searchName: { contains: "احمد" } }] })
  })
})

/**
 * T3 — the import reader and the classes/fees import.
 *
 * The reader: real bytes for every encoding (UTF-8 ± BOM, UTF-16, Windows-1256),
 * quotes with embedded commas and line breaks, delimiter detection, Windows and
 * Unix line ends, the 2000-row and 2 MB limits. The values: dates in three shapes
 * with 30 February a fault, Arabic digits, gender words, the destroyed phone, the
 * lost leading zero. The import: trial first, 409 CHANGED on a differing commit,
 * the same file twice → everything already there, two commits at once → the same
 * result, permissions per kind (teacher, parent, accountant).
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { DAY, call } from "./helpers/school"
import { POST as importPOST } from "@/app/api/v1/import/[kind]/route"
import { readImportBytes, readImportText, detectDelimiter, IMPORT_MAX_ROWS } from "@/lib/import/reader"
import { parseDateValue, parseGender, parsePhone, parseAmount, CellFault } from "@/lib/import/values"
import { trialClasses, trialFees } from "@/lib/import/kinds"

jest.setTimeout(240_000)


beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "Import school", nameAr: "Import school", code: "I" } })
  await db.academicYear.create({ data: { id: "year", schoolId: "school", name: "2026-2027", nameAr: "2026-2027", startDate: new Date("2026-08-01"), endDate: new Date("2027-06-30"), isActive: true } })
  for (const level of [1, 2]) await db.gradeLevel.create({ data: { id: `grade${level}`, schoolId: "school", name: `G${level}`, nameAr: `G${level}`, level } })
  await db.employee.create({ data: { id: "t1", schoolId: "school", employeeNo: "FAYA-EMP-0001", fullName: "Teacher One", position: "Teacher", hireDate: DAY } })
  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("T3 — the reader", () => {
  it("1. plain UTF-8 with commas", () => {
    const parsed = readImportText("a,b\n1,2\n")
    expect(parsed.headers).toEqual(["a", "b"])
    expect(parsed.rows).toEqual([["1", "2"]])
    expect(parsed.delimiter).toBe(",")
  })

  it("2. UTF-8 BOM is stripped", () => {
    const bytes = [0xef, 0xbb, 0xbf, ...new TextEncoder().encode("h1,h2\nv1,v2\n")]
    const parsed = readImportBytes(new Uint8Array(bytes))
    expect(parsed.headers[0]).toBe("h1")
  })

  it("3. UTF-16 LE BOM decodes", () => {
    const text = "h1,h2\nقيمة,2\n"
    const le = new TextEncoder().encode(text)
    const withBom = [0xff, 0xfe, ...new Uint8Array(new TextEncoder().encode(""))]
    // Encode to UTF-16LE by hand:
    const utf16 = new Uint8Array(2 + text.length * 2)
    utf16[0] = 0xff
    utf16[1] = 0xfe
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      utf16[2 + i * 2] = code & 0xff
      utf16[3 + i * 2] = code >> 8
    }
    void le
    void withBom
    const parsed = readImportBytes(utf16)
    expect(parsed.headers).toEqual(["h1", "h2"])
    expect(parsed.rows[0][0]).toBe("قيمة")
  })

  it("4. Windows-1256 bytes decode as Arabic when the bytes are not valid UTF-8", () => {
    // "اسم" in Windows-1256: C7 D3 E3
    const win1256 = new Uint8Array([0x68, 0x31, 0x2c, 0x68, 0x32, 0x0a, 0xc7, 0xd3, 0xe3, 0x2c, 0x32])
    const parsed = readImportBytes(win1256)
    expect(parsed.rows[0][0]).not.toContain("\uFFFD")
    expect(parsed.rows[0][0].length).toBeGreaterThan(0)
  })

  it("5. semicolon delimiter is found from the first line", () => {
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";")
    const parsed = readImportText("a;b\n1;2\n")
    expect(parsed.rows).toEqual([["1", "2"]])
  })

  it("6. tab delimiter (pasted cells)", () => {
    expect(detectDelimiter("a\tb\n1\t2")).toBe("\t")
    expect(readImportText("a\tb\n1\t2").rows).toEqual([["1", "2"]])
  })

  it("7. quotes keep a comma inside a cell", () => {
    const parsed = readImportText('name,note\n"Ahmed, the son","fine"\n')
    expect(parsed.rows).toEqual([["Ahmed, the son", "fine"]])
  })

  it("8. quotes keep a line break inside a cell", () => {
    const parsed = readImportText('name,note\n"Ahmed","line one\nline two"\n')
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0][1]).toBe("line one\nline two")
  })

  it("9. doubled quotes inside a cell", () => {
    const parsed = readImportText('name\n"He said ""hi"""\n')
    expect(parsed.rows[0][0]).toBe('He said "hi"')
  })

  it("10. Windows line ends (CRLF)", () => {
    expect(readImportText("a,b\r\n1,2\r\n").rows).toEqual([["1", "2"]])
  })

  it("11. a name in quotes with a comma does not shift the columns (the old fault)", () => {
    const parsed = readImportText('number,name,gender\n1,"Saleh, Ahmed",M\n')
    expect(parsed.rows[0]).toEqual(["1", "Saleh, Ahmed", "M"])
    expect(parsed.rows[0][2]).toBe("M")
  })

  it("12. a file over 2000 rows is refused before anything is read further", () => {
    const many = ["h1,h2"]
    for (let i = 0; i <= IMPORT_MAX_ROWS; i++) many.push(`${i},${i}`)
    expect(() => readImportText(many.join("\n"))).toThrow(/rows/)
  })

  it("13. a file over 2 MB is refused", () => {
    const big = "x".repeat(2 * 1024 * 1024 + 1)
    expect(() => readImportBytes(new TextEncoder().encode(big))).toThrow(/bytes/)
  })

  it("14. an empty trailing line does not become a row", () => {
    expect(readImportText("a,b\n1,2\n\n").rows).toHaveLength(1)
  })

  it("15. CRLF inside a quoted cell stays one cell", () => {
    const parsed = readImportText('a,b\n"x\r\ny",2\n')
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0][0]).toBe("x\ny")
  })
})

describe("T3 — the values", () => {
  it("dates: three shapes, always day first; 30 February is a fault", () => {
    expect(parseDateValue("2013-04-05").date.toISOString().slice(0, 10)).toBe("2013-04-05")
    expect(parseDateValue("05/04/2013").date.toISOString().slice(0, 10)).toBe("2013-04-05")
    expect(parseDateValue("5-4-2013").date.toISOString().slice(0, 10)).toBe("2013-04-05")
    expect(parseDateValue("٥-٤-٢٠١٣").date.toISOString().slice(0, 10)).toBe("2013-04-05")
    expect(() => parseDateValue("30/02/2013")).toThrow(/not a real date/)
    // Month-first is refused — whether it fails the shape or the calendar.
    expect(() => parseDateValue("02/30/2013")).toThrow(CellFault)
    expect(() => parseDateValue("")).toThrow(/empty/)
  })

  it("gender in both languages", () => {
    expect(parseGender("MALE")).toBe("MALE")
    expect(parseGender("f")).toBe("FEMALE")
    expect(parseGender("ذكر")).toBe("MALE")
    expect(parseGender("أنثى")).toBe("FEMALE")
    expect(() => parseGender("maybe")).toThrow(CellFault)
  })

  it("phones: the destroyed scientific form is a fault; the lost zero is fixed and reported", () => {
    expect(() => parsePhone("9.67771E+11")).toThrow(/Excel destroyed/)
    const fixed = parsePhone("712345678")
    expect(fixed.phone).toBe("0712345678")
    expect(fixed.fixed).toBe(true)
    expect(parsePhone("+967712345678").fixed).toBe(false)
  })

  it("amounts: two decimals, bounds", () => {
    expect(parseAmount("1500.5")).toBe(1500.5)
    expect(parseAmount("١٥٠٠")).toBe(1500)
    expect(() => parseAmount("10.999")).toThrow(/two decimals/)
    expect(() => parseAmount("-1")).toThrow(/between/)
    expect(() => parseAmount("20000000")).toThrow(/between/)
  })
})

describe("T3 — the classes and fees import", () => {
  it("a file with one fault in EACH column lists all of them for the row", async () => {
    const csv = "Grade number,Section,Capacity,Teacher staff number\n99,,99,FAYA-EMP-9999\n"
    const parsed = readImportText(csv)
    const trial = await trialClasses(db, parsed, "year")
    expect(trial.counts.faults).toBe(1)
    const faults = trial.rows[0].faults.map((f) => f.column)
    expect(faults).toEqual(["gradeNumber", "section", "capacity", "teacherNo"])
  })

  it("unknown columns are named as not imported", async () => {
    const trial = await trialClasses(db, readImportText("Grade number,Section,Capacity,Blood type\n1,A,20,O+\n"), "year")
    expect(trial.unknownColumns).toEqual(["Blood type"])
    expect(trial.counts.new).toBe(1)
  })

  it("the template's example row is recognised and refused", async () => {
    const csv = "Grade number,Section,Capacity,Teacher staff number\nEXAMPLE-ROW,EXAMPLE-ROW,EXAMPLE-ROW,EXAMPLE-ROW\n"
    const trial = await trialClasses(db, readImportText(csv), "year")
    expect(trial.counts.faults).toBe(1)
    expect(trial.rows[0].faults[0].message).toContain("example row")
  })

  it("the classes trial sees an existing class and notes what differs (never rewrites)", async () => {
    await db.classRoom.create({ data: { id: "c1", schoolId: "school", academicYearId: "year", gradeLevelId: "grade1", section: "B", capacity: 25, name: "Grade 1 - B", nameAr: "الصف 1 - B" } })
    const trial = await trialClasses(db, readImportText("Grade number,Section,Capacity\n1,B,30\n"), "year")
    expect(trial.counts.exists).toBe(1)
    expect(trial.rows[0].differs.map((d) => d.message)).toEqual(["capacity 25 → 30"])
  })

  it("the fees import: a new code makes the fee type; a clashing amount is a fault with both amounts", async () => {
    await signInAs("SCHOOL_ADMIN")
    const csv = "Code,Name,Name arabic,Frequency,Grade number,Amount\nTST,Test fee,رسوم اختبار,ANNUAL,1,1500\n"
    const first = await call(importPOST, "/x", { method: "POST", params: { kind: "fees" }, body: { text: csv, mode: "commit", expected: { new: 1, exists: 0, faults: 0 } } })
    expect(first.status).toBe(201)
    expect(await db.feeType.count({ where: { code: "TST" } })).toBe(1)
    // The same fee for the grade with ANOTHER amount: a fault that shows both.
    const clash = await trialFees(db, readImportText("Code,Name,Name arabic,Frequency,Grade number,Amount\nTST,Test fee,رسوم اختبار,ANNUAL,1,1800\n"), "year")
    expect(clash.counts.faults).toBe(1)
    expect(clash.rows[0].faults[0].message).toContain("1500")
    expect(clash.rows[0].faults[0].message).toContain("1800")
    // The same amount again: already there.
    const same = await trialFees(db, readImportText(csv), "year")
    expect(same.counts.exists).toBe(1)
  })

  it("the commit re-checks the counts: 409 CHANGED with nothing written when they differ", async () => {
    // A classes file that will gain a row between the trial and the commit is
    // hard to stage against a serializing server — the guard is the count
    // check inside the transaction, proven here by sending WRONG expected
    // counts (as if the file changed): the route must answer 409 CHANGED and
    // write nothing.
    await signInAs("SCHOOL_ADMIN")
    const csv = "Grade number,Section,Capacity,Teacher staff number\n1,Q,20,\n"
    const res = await call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: { text: csv, mode: "commit", expected: { new: 999, exists: 0, faults: 0 } } })
    expect(res.status).toBe(409)
    expect(res.error?.code).toBe("CHANGED")
    expect(await db.classRoom.count({ where: { section: "Q" } })).toBe(0)
  })

  it("the same file twice: the second trial sees everything as already there", async () => {
    await signInAs("SCHOOL_ADMIN")
    const csv = "Grade number,Section,Capacity,Teacher staff number\n1,R,20,\n"
    const first = await call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: { text: csv, mode: "commit", expected: { new: 1, exists: 0, faults: 0 } } })
    expect(first.status).toBe(201)
    expect(first.data.importNo).toMatch(/^IMP-\d{4}-\d{4}$/)
    const trial2 = await call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: { text: csv, mode: "trial" } })
    expect(trial2.data.counts.exists).toBe(1)
    expect(trial2.data.counts.new).toBe(0)
    // The duplicate check of T2 also refuses a hand-made second one.
    const dup = await call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: { text: csv, mode: "commit", expected: { new: 1, exists: 0, faults: 0 } } })
    expect(dup.status).toBe(409) // CHANGED — nothing more to create
  })

  it("two commits at the same moment end with the same result (one writes, one answers CHANGED)", async () => {
    await signInAs("SCHOOL_ADMIN")
    const csv = "Grade number,Section,Capacity,Teacher staff number\n1,S,20,\n"
    const [a, b] = await Promise.all([
      call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: { text: csv, mode: "commit", expected: { new: 1, exists: 0, faults: 0 } } }),
      call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: { text: csv, mode: "commit", expected: { new: 1, exists: 0, faults: 0 } } }),
    ])
    const created = [a, b].filter((r) => r.status === 201)
    expect(created).toHaveLength(1)
    // The loser may answer CHANGED (the counts differ) or DUPLICATE (T2's
    // same-grade-section-year rule fires inside the import) — both mean one
    // class was written, never two.
    for (const r of [a, b].filter((x) => x.status !== 201)) expect(["CHANGED", "DUPLICATE"]).toContain(r.error?.code)
    expect(await db.classRoom.count({ where: { section: "S" } })).toBe(1)
  })

  it("permissions: a teacher, a parent and an accountant on each kind", async () => {
    const teacherId = await signInAs("TEACHER")
    await sign("TEACHER", teacherId)
    // A teacher holds no classes:manage → refused on classes…
    const classes = await call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: { text: "Grade number,Section,Capacity\n1,A,20\n", mode: "trial" } })
    expect(classes.status).toBe(403)
    // …but MAY hold none of the five: refused on every kind.
    const fees = await call(importPOST, "/x", { method: "POST", params: { kind: "fees" }, body: { text: "Code,Name,Name arabic,Frequency,Grade number,Amount\nX,Y,Z,ANNUAL,1,10\n", mode: "trial" } })
    expect(fees.status).toBe(403)

    const parentId = await signInAs("PARENT")
    await sign("PARENT", parentId)
    for (const kind of ["classes", "fees"]) {
      const res = await call(importPOST, "/x", { method: "POST", params: { kind }, body: { text: "x\ny\n", mode: "trial" } })
      expect(res.status).toBe(403)
    }

    // The accountant holds finance:manage → fees allowed, classes refused.
    const accountantId = await signInAs("ACCOUNTANT")
    await sign("ACCOUNTANT", accountantId)
    const accClasses = await call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: { text: "Grade number,Section,Capacity\n1,A,20\n", mode: "trial" } })
    expect(accClasses.status).toBe(403)
    const accFees = await call(importPOST, "/x", { method: "POST", params: { kind: "fees" }, body: { text: "Code,Name,Name arabic,Frequency,Grade number,Amount\nACC,Accountant fee,رسوم,ANNUAL,2,100\n", mode: "commit", expected: { new: 1, exists: 0, faults: 0 } } })
    expect(accFees.status).toBe(201)
  })

  it("2001 rows through the route: refused with a clear message", async () => {
    await signInAs("SCHOOL_ADMIN")
    const lines = ["Grade number,Section,Capacity"]
    for (let i = 0; i <= IMPORT_MAX_ROWS; i++) lines.push(`1,${i},20`)
    const res = await call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: { text: lines.join("\n"), mode: "trial" } })
    expect(res.status).toBe(422)
    expect(res.error?.message).toMatch(/2000|rows/)
  })

  it("no active school year: refused with a sentence that says where to make one", async () => {
    await db.academicYear.update({ where: { id: "year" }, data: { isActive: false } })
    await signInAs("SCHOOL_ADMIN")
    const res = await call(importPOST, "/x", { method: "POST", params: { kind: "classes" }, body: { text: "Grade number,Section,Capacity\n1,A,20\n", mode: "trial" } })
    expect(res.status).toBe(422)
    expect(res.error?.message).toMatch(/Academic years/)
    await db.academicYear.update({ where: { id: "year" }, data: { isActive: true } })
  })

  it("staff/students/guardians became available in T4 — the dispatch runs their trial", async () => {
    await signInAs("SCHOOL_ADMIN")
    // A missing required column stops the import: the trial answers with
    // faults naming the column.
    const res = await call(importPOST, "/x", { method: "POST", params: { kind: "students" }, body: { text: "x\ny\n", mode: "trial" } })
    expect(res.status).toBe(200)
    expect(res.data.counts.faults).toBe(1)
  })
})

async function sign(roleKey: string, userId: string) {
  await signInAs(roleKey, userId)
}

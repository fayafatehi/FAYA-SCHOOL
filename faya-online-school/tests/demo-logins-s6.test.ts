/**
 * S6.9 — the demo nurse is on the list of demo logins, and the docs no longer
 * claim what is not true.
 *
 * Fault on safety/s5-money: src/lib/demo.ts lists twelve demo logins but not
 * the nurse (nurse@faya.school), although the HEALTH_OFFICER role and the seed
 * user exist since S3; docs/CHANGELOG.md, docs/SECURITY.md and
 * docs/TASK_TRACKER.md still say the librarian gets nothing else and that the
 * block works everywhere — both claims were corrected by the review.
 */
import { DEMO_EMAILS } from "@/lib/demo"
import { readFileSync } from "node:fs"
import path from "node:path"

describe("S6.9 — the demo logins", () => {
  it("include the nurse", () => {
    expect(["nurse@faya.school is a demo login", DEMO_EMAILS.includes("nurse@faya.school")]).toEqual(["nurse@faya.school is a demo login", true])
  })

  it("keep every earlier login", () => {
    expect(DEMO_EMAILS.length).toBeGreaterThanOrEqual(13)
    for (const email of ["accountant@faya.school", "librarian@faya.school", "hr@faya.school"]) {
      expect(DEMO_EMAILS).toContain(email)
    }
  })
})

describe("S6.9 — the docs say what the code does", () => {
  const DOC = path.resolve(__dirname, "../docs")
  const files = ["CHANGELOG.md", "SECURITY.md", "TASK_TRACKER.md"]

  it("no doc line says the librarian gets nothing else", () => {
    for (const file of files) {
      const text = readFileSync(path.join(DOC, file), "utf8")
      expect([`${file} keeps the false librarian claim`, /librarian[^\n]*(nothing else|nothing but (name|the name)|only (gets )?name, number, class and photo, nothing else)/i.test(text) && /nothing else/i.test(text)]).toEqual([`${file} keeps the false librarian claim`, false])
    }
  })

  it("no doc line claims the block works everywhere", () => {
    for (const file of files) {
      const text = readFileSync(path.join(DOC, file), "utf8")
      expect([`${file} keeps the false everywhere claim`, /works everywhere/i.test(text)]).toEqual([`${file} keeps the false everywhere claim`, false])
    }
  })

  it("each doc carries the S6 corrections", () => {
    for (const file of files) {
      const text = readFileSync(path.join(DOC, file), "utf8")
      expect([`${file} mentions the S6 corrections`, text.includes("S6")]).toEqual([`${file} mentions the S6 corrections`, true])
    }
  })
})

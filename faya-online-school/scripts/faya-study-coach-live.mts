// FUT-04 batch 1 live check: build coach cards for the whole admin scope and
// verify the non-LOW students carry concrete actions, weakest subjects and
// upcoming homework from real data.
import { PrismaClient } from "@prisma/client"
import { buildStudyCoachCards } from "../src/lib/study-coach"

const db = new PrismaClient()

async function main() {
  const students = await db.student.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
    orderBy: { studentNo: "asc" },
  })
  const cards = await buildStudyCoachCards(students)
  const nonLow = cards.filter((c) => c.level !== "LOW")
  console.log(`cards=${cards.length} nonLow=${nonLow.length}`)
  for (const c of nonLow) {
    console.log(`- ${c.studentNo} ${c.level} score=${c.score}`)
    for (const a of c.actions) console.log(`  en: ${a.text.slice(0, 72)}`)
    for (const a of c.actions) console.log(`  ar: ${a.textAr.slice(0, 40)}`)
    console.log(`  weakest: ${c.weakestSubjects.map((s) => `${s.name} ${s.avgPct}%`).join(", ") || "none"}`)
    console.log(`  nextDue: ${c.nextDue.map((d) => d.title.slice(0, 24)).join(" | ") || "none"}`)
  }
  const low = cards.find((c) => c.level === "LOW")
  console.log(`low card actions=${low?.actions.length ?? "?"} (encouragement only)`)
  if (nonLow.length === 0) throw new Error("expected non-LOW students in seed data")
  if (nonLow.some((c) => c.actions.length === 0)) throw new Error("non-LOW card without actions")
  console.log("STUDY-COACH LIVE CHECK PASSED")
}

main()
  .catch((e) => {
    console.error("FAILED:", e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())

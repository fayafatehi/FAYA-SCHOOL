// U5 point 8: existing databases get the three new roles by a script like
// prisma/changes/2026-12-31-welfare-officer.ts, which can run twice.
// Run: npx tsx prisma/changes/2026-12-31-vice-principal-counselor-exam-officer.ts
import { PrismaClient } from "@prisma/client"

const db = new PrismaClient()

const ROLES = [
  { key: "VICE_PRINCIPAL", name: "Vice Principal", nameAr: "وكيل المدرسة", description: "What the principal has, without message review, HR and audit" },
  { key: "EXAM_OFFICER", name: "Exam Officer", nameAr: "مسؤول الاختبارات", description: "All exams and the question bank; not grading" },
  { key: "COUNSELOR", name: "Counselor", nameAr: "المرشد الطلابي", description: "Read-only guidance view; no health, no money, no concerns" },
]

async function main() {
  for (const r of ROLES) {
    await db.role.upsert({ where: { key: r.key }, update: {}, create: r })
    console.log(`role ${r.key}: ok`)
  }
  await db.$disconnect()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})

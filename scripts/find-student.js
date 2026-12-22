const { PrismaClient } = require("@prisma/client")
const db = new PrismaClient()

async function main() {
  const student = await db.student.findFirst({
    where: { user: { email: "student@faya.school" } },
    select: { id: true, currentClassRoomId: true, fullName: true },
  })
  console.log(JSON.stringify(student))
  await db.$disconnect()
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

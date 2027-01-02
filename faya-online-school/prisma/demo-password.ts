/**
 * Gives the demo users the password that FAYA_DEMO_PASSWORD holds now.
 *
 * scripts/faya-render-start.mjs runs this at a start where the variable is not
 * the one used last. Without it a changed variable had no effect, and nobody
 * could sign in with the password the Environment page shows.
 *
 * It touches only the accounts that prisma/seed.ts made, and only in the
 * school that it made. A school from /setup is left alone.
 */
import { PrismaClient } from "@prisma/client"

import { hashPassword } from "../src/lib/auth/password"
import { DEMO_ACCOUNTS, DEMO_SCHOOL_CODE, demoPassword, publicDemoProblem } from "../src/lib/demo"

const db = new PrismaClient()

async function main() {
  const problem = publicDemoProblem()
  if (problem) throw new Error(problem)
  const schools = await db.school.findMany({ select: { code: true } })
  if (schools.length !== 1 || schools[0].code !== DEMO_SCHOOL_CODE) {
    console.log("This is not the demo school, so no password is changed.")
    return
  }
  const passwordHash = await hashPassword(demoPassword())
  const { count } = await db.user.updateMany({
    where: { email: { in: DEMO_ACCOUNTS } },
    data: { passwordHash, failedAttempts: 0, lockedUntil: null },
  })
  console.log(`${count} demo users now have the password in FAYA_DEMO_PASSWORD.`)
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())

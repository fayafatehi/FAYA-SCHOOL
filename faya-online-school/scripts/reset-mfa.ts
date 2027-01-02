// U1 point 13: the last SUPER_ADMIN lost their phone and has no recovery
// code left. Run ON THE SERVER:
//   npx tsx scripts/reset-mfa.ts
// It asks for the e-mail address twice (a typing mistake must not switch off
// somebody else's two-step sign-in), switches two-step sign-in off for that
// one account, deletes its recovery codes and raises the session version —
// every session of the account is over and the person sets it up again.
// The console and the audit log never see a code, key or secret.
import * as readline from "node:readline"
import { PrismaClient } from "@prisma/client"

const db = new PrismaClient()

function ask(rl: readline.Interface, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, (answer) => resolve(answer)))
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })

  const first = (await ask(rl, "The e-mail address to reset two-step sign-in for: ")).trim().toLowerCase()
  const second = (await ask(rl, "Once more, to be sure: ")).trim().toLowerCase()
  rl.close()

  if (!first || first !== second) {
    console.error("The two addresses are not the same. Nothing was changed.")
    process.exit(1)
  }

  const user = await db.user.findUnique({
    where: { email: first },
    include: { roles: { include: { role: { select: { key: true } } } } },
  })
  if (!user) {
    console.error("No account carries that address. Nothing was changed.")
    process.exit(1)
  }
  if (!user.mfaEnabled && !user.mfaSecret && !user.mfaPendingSecret) {
    console.log("Two-step sign-in is not on for that account. Nothing was changed.")
    await db.$disconnect()
    return
  }

  const roles = user.roles.map((r) => r.role.key)
  await db.$transaction([
    db.user.update({
      where: { id: user.id },
      data: { mfaEnabled: false, mfaSecret: null, mfaPendingSecret: null, lastTotpStep: 0, sessionVersion: { increment: 1 } },
    }),
    db.recoveryCode.deleteMany({ where: { userId: user.id } }),
  ])

  await db.auditLog.create({
    data: {
      userId: user.id,
      action: "MFA_RESET",
      entity: "User",
      entityId: user.id,
      meta: JSON.stringify({ reason: "Lost phone and no recovery code — reset from the server (scripts/reset-mfa.ts)", via: "script", roles }),
    },
  })

  // No code, key or secret is ever printed.
  console.log(`Two-step sign-in is off for ${user.email} (${roles.join(", ") || "no roles"}).`)
  console.log("All their sessions are over. They can sign in with the password and set it up again.")
  await db.$disconnect()
}

main().catch((e) => {
  console.error("The reset failed:", e instanceof Error ? e.message : e)
  process.exit(1)
})

import { Suspense } from "react"
import { connection } from "next/server"

import { demoLogins } from "@/lib/demo"
import { db } from "@/lib/prisma"
import { setupState } from "@/lib/setup"
import { LoginForm } from "./login-form"

export default async function LoginPage() {
  await connection() // the settings are read for each visit, not at build time
  const notSetUp = await setupState(db).then((state) => state !== "DONE", () => false)
  return (
    <Suspense>
      <LoginForm demo={demoLogins()} notSetUp={notSetUp} />
    </Suspense>
  )
}

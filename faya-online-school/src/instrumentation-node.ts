import { authSecretHelp, authSecretProblem } from "@/lib/auth/secret"

export function checkSettings() {
  const problem = authSecretProblem(process.env.AUTH_SECRET)
  if (!problem) return
  console.error(`\n${authSecretHelp(problem)}\n`)
  process.exit(1)
}

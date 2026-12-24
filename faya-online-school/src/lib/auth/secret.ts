// AUTH_SECRET signs sign-ins, check-in codes and document codes. The server
// refuses to start without a private one (src/instrumentation.ts), and nothing
// is signed or accepted with a missing, short or published value.

const MIN_LENGTH = 32

/** Values that are public because this repository contained them, or placeholder text. */
const PUBLISHED = ["faya-dev-secret-change-me-0123456789abcdef", "insecure-fallback-secret-do-not-use-in-prod!"]
const PLACEHOLDER = /change[-_ ]?me|replace[-_ ]?with|your[-_ ]secret|openssl rand/i

/** What is wrong with this value, or null when it can be used. */
export function authSecretProblem(secret: string | undefined): string | null {
  if (!secret || !secret.trim()) return "AUTH_SECRET is missing."
  if (secret.length < MIN_LENGTH) return `AUTH_SECRET is too short: it needs at least ${MIN_LENGTH} characters.`
  if (PUBLISHED.includes(secret) || PLACEHOLDER.test(secret)) return "AUTH_SECRET is the sample value, which anyone can read in the repository."
  if (new Set(secret).size < 10) return "AUTH_SECRET is too easy to guess."
  return null
}

export function authSecretHelp(problem: string): string {
  return [
    `${problem} The server will not start until it is a private random value.`,
    "Make a new one, then put it in the .env file as AUTH_SECRET=<the value>:",
    "",
    "  PowerShell:",
    "    $b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)",
    "  macOS or Linux:",
    "    openssl rand -base64 48",
    "",
    "Changing it signs everyone out once, and codes on receipts, report cards and class check-ins made before then stop working.",
  ].join("\n")
}

/** The signing secret. Throws rather than sign with a value that is not private. */
export function authSecret(): string {
  const secret = process.env.AUTH_SECRET
  const problem = authSecretProblem(secret)
  if (problem) throw new Error(problem)
  return secret as string
}

export function authSecretKey(): Uint8Array {
  return new TextEncoder().encode(authSecret())
}

// The demo logins made by prisma/seed.ts. They are public, so the sign-in page
// shows them only when this server is set up as a demo. Import this from
// server code only: a client component would ship the list to every visitor.

export const DEMO_PASSWORD = "Faya@2026"

// S6.9: exported so tests and the sign-in page read the same list.
export const DEMO_EMAILS = [
  "superadmin@faya.school",
  "admin@faya.school",
  "principal@faya.school",
  "academic@faya.school",
  "teacher@faya.school",
  "student@faya.school",
  "parent@faya.school",
  "accountant@faya.school",
  "admission@faya.school",
  "hr@faya.school",
  "librarian@faya.school",
  "nurse@faya.school",
  "itsupport@faya.school",
]

/** Every account that prisma/seed.ts makes. */
export const DEMO_ACCOUNTS = [...DEMO_EMAILS, "welfare@faya.school", "welfare2@faya.school"]

/** The code of the school that prisma/seed.ts makes. /setup uses another one. */
export const DEMO_SCHOOL_CODE = "FAYA-HQ"

export interface DemoLogins {
  password: string
  emails: string[]
}

/** The demo logins when FAYA_DEMO_LOGINS=1, otherwise null. A demo with a
 *  password of its own never shows it: the page is open to everybody. */
export function demoLogins(): DemoLogins | null {
  if (process.env.FAYA_DEMO_PASSWORD) return null
  return process.env.FAYA_DEMO_LOGINS === "1" ? { password: DEMO_PASSWORD, emails: DEMO_EMAILS } : null
}

/** A space or a line end that came along with a paste is not part of it. */
const ownPassword = () => (process.env.FAYA_DEMO_PASSWORD ?? "").trim()

/** The password the demo data gets: the public one, or the private one from
 *  FAYA_DEMO_PASSWORD. */
export function demoPassword(): string {
  return ownPassword() || DEMO_PASSWORD
}

const MIN_PRIVATE = 12

/** Why a demo school may not be put on a public server (NODE_ENV production),
 *  or null when it may. The demo addresses are in the public repository, so
 *  there the password has to be private. */
export function publicDemoProblem(): string | null {
  if (process.env.FAYA_DEMO_SCHOOL !== "1") return "The demo data is not for production, so nothing was changed. Open /setup to start a real school."
  const own = ownPassword()
  if (own === DEMO_PASSWORD) return "FAYA_DEMO_PASSWORD is the public demo password, so nothing was changed. Choose a private one."
  // bcrypt reads the first 72 bytes only.
  if (own.length < MIN_PRIVATE || Buffer.byteLength(own) > 72) return `FAYA_DEMO_PASSWORD needs ${MIN_PRIVATE} to 72 characters, so nothing was changed.`
  return null
}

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

export interface DemoLogins {
  password: string
  emails: string[]
}

/** The demo logins when FAYA_DEMO_LOGINS=1, otherwise null. */
export function demoLogins(): DemoLogins | null {
  return process.env.FAYA_DEMO_LOGINS === "1" ? { password: DEMO_PASSWORD, emails: DEMO_EMAILS } : null
}

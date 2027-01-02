// The portal gate — no session → the sign-in page. The two-step set-up
// redirect is NOT here: /portal/security IS the set-up page, and a layout
// gate would redirect it to itself. Every other portal page checks
// mfaSetupRequired (one line, see mfa-gate.ts); the security page never does.
import { redirect } from "next/navigation"

import { getFreshSession } from "@/lib/auth/fresh-session"

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const session = await getFreshSession()
  if (!session) redirect("/login?next=/portal")
  return <>{children}</>
}

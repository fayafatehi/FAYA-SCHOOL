import { db } from "@/lib/prisma"
import { fail, handle, ok } from "@/lib/api"
import { getClientIp, logAudit } from "@/lib/audit"
import { rateLimit } from "@/lib/rate-limit"
import { runSetup, setupKeyMatches, setupSchema, setupState } from "@/lib/setup"

/** POST: first-run setup. No sign-in exists yet, so it asks for the SETUP_KEY of the server. */
export async function POST(req: Request) {
  return handle(async () => {
    const ip = getClientIp(req)
    // One shared limit as well, because the address comes from a header.
    if (!rateLimit(`setup:${ip}`, 20, 15 * 60_000).allowed || !rateLimit("setup", 50, 15 * 60_000).allowed) {
      return fail("RATE_LIMITED", "Too many attempts. Try again later.", 429)
    }

    const state = await setupState(db)
    if (state === "DONE") return fail("ALREADY_SET_UP", "This school is already set up", 409)
    if (state === "NO_KEY") return fail("SETUP_KEY_MISSING", "Set SETUP_KEY in the server settings first", 503)

    const body = setupSchema.parse(await req.json())
    if (!setupKeyMatches(body.setupKey)) return fail("WRONG_SETUP_KEY", "The setup key is not right", 403)

    const result = await runSetup(db, body)
    if (!result) return fail("ALREADY_SET_UP", "This school is already set up", 409)
    await logAudit({ userId: result.userId, action: "FIRST_SETUP", entity: "School", entityId: result.schoolId, ip })
    return ok({ email: body.email }, 201)
  })
}

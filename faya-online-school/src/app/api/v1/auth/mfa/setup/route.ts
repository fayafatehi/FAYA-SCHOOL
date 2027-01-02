// U1 point 1: switching two-step sign-in on starts here. A key is generated
// and waits in mfaPendingSecret — an earlier two-step sign-in stays as it is
// until the right code confirms. The QR is made on the server.

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { generateSecret, otpauthUrl } from "@/lib/auth/totp"

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const session = g.session

    const user = await db.user.findUnique({ where: { id: session.sub } })
    if (!user || !user.isActive) return fail("INVALID_CREDENTIALS", "Invalid email or password", 401)
    if (user.mfaEnabled) return fail("ALREADY_ENABLED", "Two-step sign-in is already on", 409)

    const secret = generateSecret()
    await db.user.update({ where: { id: user.id }, data: { mfaPendingSecret: secret } })

    const school = await db.school.findFirst()
    const issuer = session.locale === "ar" && school?.nameAr ? school.nameAr : (school?.name ?? "FAYA-Online-School")
    const url = otpauthUrl(user.email, secret, issuer)

    // The QR is made on the server (qrcode), never in the browser.
    const QRCode = (await import("qrcode")).default
    const qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 220 })

    await logAudit({ userId: user.id, action: "MFA_SETUP_STARTED", entity: "User", entityId: user.id, ip: getClientIp(req) })

    // The own browser keeps its session; nothing about the account changed yet.
    return ok({ otpauthUrl: url, key: secret, qrDataUrl })
  })
}

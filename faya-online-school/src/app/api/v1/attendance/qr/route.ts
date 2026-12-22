import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { generateCheckinToken, toDateKey } from "@/lib/qr"
import QRCode from "qrcode"

/** GET /api/v1/attendance/qr?classRoomId=..&date=YYYY-MM-DD — daily check-in QR (attendance:mark). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:mark")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const classRoomId = url.searchParams.get("classRoomId")
    const dateStr = url.searchParams.get("date") ?? toDateKey(new Date())
    if (!classRoomId) return fail("VALIDATION_ERROR", "classRoomId required", 422)

    const cls = await db.classRoom.findUnique({ where: { id: classRoomId } })
    if (!cls) return fail("NOT_FOUND", "Class not found", 404)

    const date = new Date(`${dateStr}T00:00:00`)
    const token = generateCheckinToken(classRoomId, date)

    // The QR encodes the in-app check-in URL so any phone camera opens the flow.
    const appUrl = process.env.APP_URL ?? "http://localhost:3000"
    const payload = `${appUrl}/check-in?token=${encodeURIComponent(token)}`

    const dataUrl = await QRCode.toDataURL(payload, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 320,
      color: { dark: "#14232B", light: "#FFFFFF" },
    })

    await logAudit({
      userId: g.session.sub,
      action: "QR_ISSUE",
      entity: "AttendanceSession",
      meta: { classRoomId, date: dateStr },
      ip: getClientIp(req),
    })

    return ok({ token, payload, dataUrl, classRoomId, date: dateStr })
  })
}

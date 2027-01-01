// Public document verification endpoint (P8-08). No auth: anyone scanning the
// QR code on a receipt / report card lands here. Rate-limited per IP, the
// response exposes only the minimal public document fields — never internal
// ids beyond the verified document number.
import { db } from "@/lib/prisma"
import { ok, fail, handle } from "@/lib/api"
import { getClientIp } from "@/lib/audit"
import { rateLimit } from "@/lib/rate-limit"
import { parseDocCode } from "@/lib/verify"
import { gpaFromPct } from "@/lib/grading"

const NOT_VALID = () => fail("NOT_FOUND", "Invalid verification code", 404)

/** GET /api/v1/verify/[code] — resolve a doc verification code (public). */
export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  return handle(async () => {
    const ip = getClientIp(req)
    const limiter = rateLimit(`verify:${ip}`, 30, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many verification attempts. Try again later.", 429)
    }

    const { code } = await ctx.params
    const parsed = parseDocCode(code)
    if (!parsed) return NOT_VALID()

    if (parsed.kind === "RECEIPT") {
      const payment = await db.payment.findUnique({
        where: { id: parsed.id },
        select: {
          receiptNo: true,
          amount: true,
          paidAt: true,
          invoice: {
            select: {
              invoiceNo: true,
              student: { select: { fullName: true, fullNameAr: true } },
            },
          },
        },
      })
      if (!payment) return NOT_VALID()
      return ok({
        kind: "RECEIPT",
        doc: {
          receiptNo: payment.receiptNo,
          amount: payment.amount,
          paidAt: payment.paidAt,
          studentName: payment.invoice.student.fullName,
          studentNameAr: payment.invoice.student.fullNameAr,
          invoiceNo: payment.invoice.invoiceNo,
        },
      })
    }

    // M3: a credit note verifies like a receipt — minimal public fields.
    if (parsed.kind === "CREDIT_NOTE") {
      const note = await db.creditNote.findUnique({
        where: { id: parsed.id },
        select: {
          creditNo: true,
          amount: true,
          createdAt: true,
          status: true,
          invoice: { select: { invoiceNo: true } },
        },
      })
      if (!note || note.status !== "APPROVED") return NOT_VALID()
      return ok({
        kind: "CREDIT_NOTE",
        doc: {
          creditNo: note.creditNo,
          amount: note.amount,
          createdAt: note.createdAt,
          status: note.status,
          invoiceNo: note.invoice.invoiceNo,
        },
      })
    }

    const card = await db.reportCard.findUnique({
      where: { id: parsed.id },
      select: {
        average: true,
        publishedAt: true,
        term: { select: { name: true, nameAr: true } },
        student: { select: { fullName: true, fullNameAr: true } },
      },
    })
    if (!card) return NOT_VALID()
    // R2: the document check answers with the newest published version's
    // average, so later grade changes never alter a verified card. (The
    // endpoint stays read-only; published cards keep their stored average
    // until staff issue a correction.)
    const latest = card.publishedAt
      ? await db.reportCardVersion.findFirst({ where: { cardId: parsed.id }, orderBy: { version: "desc" }, select: { version: true, average: true } })
      : null
    const average = (latest ?? card).average
    return ok({
      kind: "REPORT",
      doc: {
        studentName: card.student.fullName,
        studentNameAr: card.student.fullNameAr,
        term: card.term.name,
        termAr: card.term.nameAr,
        gpa: average !== null ? gpaFromPct(average) : null,
        issuedAt: card.publishedAt,
        version: latest?.version ?? null,
      },
    })
  })
}

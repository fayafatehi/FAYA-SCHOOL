// U3 point 2: e-mail through Resend.
//   POST https://api.resend.com/emails, Authorization: Bearer, JSON with
//   from, to, subject, text and html, answer { id }. Header Idempotency-Key
//   with the id of the delivery: the same key within 24 hours sends nothing
//   twice. After 24 hours never repeat (the key carries the date). 409
//   concurrent_idempotent_requests: later again. 409 invalid_idempotent_request:
//   FAILED. The html is made by one function that escapes everything, right
//   to left for Arabic, with the school's name and phone, no pictures from
//   outside and no tracking.
import type { ProviderAnswer } from "@/lib/outbox"
import { providerEnvValue } from "./config"

const RESEND_URL = "https://api.resend.com/emails"

/** The idempotency key of a delivery: the day + the delivery id — after 24
 *  hours the key is never reused, so a day-old retry sends for real. */
export function resendIdempotencyKey(deliveryId: string, at = new Date()): string {
  const day = at.toISOString().slice(0, 10)
  return `${day}:${deliveryId}`
}

/** One HTML e-mail, everything escaped. dir="rtl" for Arabic. The school's
 *  name and phone in the footer. No pictures from outside, no tracking. */
export function renderEmailHtml(params: {
  body: string
  locale: "en" | "ar"
  schoolName: string
  schoolNameAr?: string | null
  schoolPhone?: string | null
}): string {
  const escape = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  const rtl = params.locale === "ar"
  const paragraphs = params.body
    .split(/\n{2,}|\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 12px">${escape(p)}</p>`)
    .join("\n")
  const school = escape(rtl ? (params.schoolNameAr ?? params.schoolName) : params.schoolName)
  const phone = params.schoolPhone ? ` · ${escape(params.schoolPhone)}` : ""
  return `<div dir="${rtl ? "rtl" : "ltr"}" style="font-family:Tahoma,Arial,sans-serif;font-size:14px;line-height:1.6;color:#111;max-width:560px;margin:0 auto">
${paragraphs}
<p style="margin:16px 0 0;color:#555;font-size:1em;border-top:1px solid #ddd;padding-top:8px">${school}${phone}</p>
</div>`
}

export async function sendViaResend(params: {
  deliveryId: string
  from: string
  to: string
  subject: string
  text: string
  html: string
}): Promise<ProviderAnswer> {
  const apiKey = providerEnvValue("resend", "RESEND_API_KEY")
  if (!apiKey) return { kind: "failed", code: "RESEND_KEY_MISSING" }

  let res: Response
  try {
    res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Idempotency-Key": resendIdempotencyKey(params.deliveryId),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: params.from, to: [params.to], subject: params.subject, text: params.text, html: params.html }),
      signal: AbortSignal.timeout(8000),
    })
  } catch (e) {
    const err = e as { message?: string; cause?: { name?: string; message?: string } }
    const text = `${err.message ?? ""} ${err.cause?.name ?? ""} ${err.cause?.message ?? ""}`
    if (/timeout|abort/i.test(text)) return { kind: "unknown", code: "TIMEOUT" }
    return { kind: "no-connection" }
  }
  const body = await res.text().catch(() => "")
  if (res.status === 429) {
    const ra = res.headers.get("retry-after")
    return { kind: "rate-limited", retryAfterSec: ra && /^\d+$/.test(ra) ? Number(ra) : undefined }
  }
  if (res.status === 409) {
    // The 409 codes Resend documents for idempotency, classified off the body.
    if (body.includes("concurrent_idempotent_request")) return { kind: "no-connection" } // later again
    if (body.includes("invalid_idempotent_request")) return { kind: "failed", code: "RESEND_IDEMPOTENT_INVALID" }
    return { kind: "failed", code: "RESEND_409" }
  }
  if (res.status >= 500) return { kind: "unknown", code: `RESEND_${res.status}` }
  if (res.status >= 400) return { kind: "failed", code: `RESEND_${res.status}` }
  return { kind: "ok" } // { id } — a repeat with the same key sends nothing
}

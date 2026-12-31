// Pure audience/broadcast helpers for the notification center.
// No Prisma or server-only imports: safe for unit tests and client bundles.

export type Audience = "ALL_STAFF" | "ALL_PARENTS" | "ALL_STUDENTS" | "CLASS"

export const BROADCAST_CHANNELS = ["IN_APP", "EMAIL", "SMS", "WHATSAPP", "PUSH"] as const
export type BroadcastChannel = (typeof BROADCAST_CHANNELS)[number]

/** One broadcast target, normalized across the Employee/Guardian/Student sources. */
export type BroadcastRecipient = {
  userId: string | null // linked User id (null => no in-app / push delivery)
  // L1.6: the guardian row's id, so the WhatsApp gate can find the paper
  // consent of a guardian who has no user account.
  guardianId?: string | null
  name: string
  nameAr: string | null
  email: string | null
  phone: string | null
  locale: "en" | "ar"
}

/**
 * Locale rule for outgoing broadcast bodies: the recipient's linked User.locale
 * ("ar"/"en") wins; otherwise the audience default applies — Arabic for parents,
 * English for staff and students.
 */
export function pickRecipientLocale(userLocale: string | null | undefined, fallback: "en" | "ar"): "en" | "ar" {
  if (userLocale === "ar" || userLocale === "en") return userLocale
  return fallback
}

/** Audience-level locale fallback used when the recipient has no linked User. */
export function audienceLocaleFallback(audience: Audience): "en" | "ar" {
  return audience === "ALL_PARENTS" ? "ar" : "en"
}

/** Best contact address for a channel; null => the recipient is skipped for it. */
export function contactForChannel(recipient: BroadcastRecipient, channel: BroadcastChannel): string | null {
  if (channel === "EMAIL") return recipient.email
  if (channel === "SMS" || channel === "WHATSAPP") return recipient.phone
  // IN_APP and PUSH are user-bound (the linked user is the "address").
  return recipient.userId
}

/** Localized template variables for one recipient. */
export function broadcastVars(args: { fullName?: string | null; fullNameAr?: string | null; locale: "en" | "ar" }): Record<string, string> {
  const fullName = args.fullName?.trim() || ""
  const fullNameAr = args.fullNameAr?.trim() || ""
  const localized = args.locale === "ar" ? fullNameAr || fullName : fullName || fullNameAr
  return {
    studentName: localized,
    fullName,
    fullNameAr,
  }
}

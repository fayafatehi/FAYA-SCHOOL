// U3 points 4-6: a school that writes first may only send templates Meta
// approved. Free text is refused — every WhatsApp message goes as a template.
// Six templates × two languages, each with a fixed order of its values. The
// school enters the approved name for each language; without a name for that
// language: TEMPLATE_MISSING and the screen says which one. No message falls
// back to free text.
//
// U2 point 9's phone rules and the outbox carry the rest.

export type WhatsAppTemplateKind = "ABSENCE" | "CORRECTION_PRESENT" | "CORRECTION_LATE" | "FEE_DUE" | "FEE_OVERDUE" | "GENERAL"

/** The value order of each template — the school must build the Meta form
 *  exactly like this ({{1}}, {{2}}, … in this order). */
export const WHATSAPP_TEMPLATE_KINDS: WhatsAppTemplateKind[] = [
  "ABSENCE",
  "CORRECTION_PRESENT",
  "CORRECTION_LATE",
  "FEE_DUE",
  "FEE_OVERDUE",
  "GENERAL",
]

/** The exact text to copy into Meta's form, per kind and language, with the
 *  numbered placeholders in the fixed order. */
export const WHATSAPP_TEMPLATE_TEXT: Record<WhatsAppTemplateKind, { en: string; ar: string }> = {
  ABSENCE: {
    en: "Hello {{1}}, the school recorded an absence today. Please open the FAYA app for the details or call the school. Replies to this message are not read: {{2}}",
    ar: "الملاحظ: {{1}}، سجّلت المدرسة غيابًا اليوم. من فضلك افتح تطبيق فايا للتفاصيل أو اتصل بالمدرسة. لا يقرأ أحد الردود على هذه الرسالة: {{2}}",
  },
  CORRECTION_PRESENT: {
    en: "Hello {{1}}, a correction from the school: the attendance was corrected to present. Open the FAYA app for the details. Replies to this message are not read: {{2}}",
    ar: "الملاحظ: {{1}}، تصحيح من المدرسة: تم تعديل الحضور إلى حاضر. افتح تطبيق فايا للتفاصيل. لا يقرأ أحد الردود على هذه الرسالة: {{2}}",
  },
  CORRECTION_LATE: {
    en: "Hello {{1}}, a correction from the school: the attendance was corrected to arrived late. Open the FAYA app for the details. Replies to this message are not read: {{2}}",
    ar: "الملاحظ: {{1}}، تصحيح من المدرسة: تم تعديل الحضور إلى وصل متأخرًا. افتح تطبيق فايا للتفاصيل. لا يقرأ أحد الردود على هذه الرسالة: {{2}}",
  },
  FEE_DUE: {
    en: "Hello {{1}}, an invoice is due at the school. Please open the FAYA app to see it and pay. Replies to this message are not read: {{2}}",
    ar: "الملاحظ: {{1}}، فاتورة مستحقة في المدرسة. من فضلك افتح تطبيق فايا لرؤيتها والسداد. لا يقرأ أحد الردود على هذه الرسالة: {{2}}",
  },
  FEE_OVERDUE: {
    en: "Hello {{1}}, an invoice at the school is past its due date. Please open the FAYA app to see it and pay. Replies to this message are not read: {{2}}",
    ar: "الملاحظ: {{1}}، فاتورة في المدرسة تجاوزت تاريخ الاستحقاق. من فضلك افتح تطبيق فايا لرؤيتها والسداد. لا يقرأ أحد الردود على هذه الرسالة: {{2}}",
  },
  GENERAL: {
    en: "Hello {{1}}, the school has a message for you. Please open the FAYA app or call the school. Replies to this message are not read: {{2}}",
    ar: "الملاحظ: {{1}}، المدرسة لديها رسالة إليك. من فضلك افتح تطبيق فايا أو اتصل بالمدرسة. لا يقرأ أحد الردود على هذه الرسالة: {{2}}",
  },
}

/** The settings keys for the approved names per kind and language. */
export function templateNameSettingKey(kind: WhatsAppTemplateKind, lang: "en" | "ar"): string {
  return `whatsapp.template.${kind}.${lang}`
}

export class TemplateMissingError extends Error {
  constructor(readonly kind: WhatsAppTemplateKind, readonly lang: "en" | "ar") {
    super(`TEMPLATE_MISSING: the approved name for ${kind} (${lang}) is not entered`)
  }
}

/**
 * U2/U3: the child's name as short as it can SAFELY be — firstNameAr when it
 * is filled, otherwise the full name. NEVER a name cut at a space (عبد الله
 * cut at the space becomes عبد).
 */
export function childShortName(firstNameAr: string | null | undefined, fullName: string, fullNameAr?: string | null): string {
  if (firstNameAr && firstNameAr.trim()) return firstNameAr.trim()
  if (fullNameAr && fullNameAr.trim()) return fullNameAr.trim()
  return fullName
}

/** Values may have no line breaks, tabs or long runs of spaces: one function. */
export function cleanTemplateValue(value: string): string {
  return value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, 200)
}

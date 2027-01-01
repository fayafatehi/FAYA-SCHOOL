// K2 (plan v3): consents — the kinds, the resolution rules, and the one
// WhatsApp gate every sender uses.
//
// Rules, in one place:
//  - an answer is YES or NO; NOT ANSWERED COUNTS AS NO; nothing is taken
//    away from a family that says no;
//  - answers are append-only rows; the NEWEST row per guardian and kind
//    counts, and only answers made for the CURRENT text version count;
//  - for a child's kinds, only guardians whose link is NOT blocked count,
//    and if the guardians' answers DIFFER, NO wins (an unanswered guardian
//    counts as NO, so a single YES with an unanswered second guardian is a
//    NO — the safe side);
//  - a guardian whose every link to a child is blocked cannot answer, and
//    their earlier answers stop counting.
import { db } from "@/lib/prisma"

export type ConsentSubject = "CHILD" | "GUARDIAN"
export type ConsentValue = "YES" | "NO"

export interface ConsentKind {
  key: string
  subject: ConsentSubject
  titleEn: string
  titleAr: string
}

export const CONSENT_KINDS: ConsentKind[] = [
  { key: "PHOTOS_INTERNAL", subject: "CHILD", titleEn: "Photos and videos used inside the school", titleAr: "الصور ومقاطع الفيديو داخل المدرسة" },
  { key: "PHOTOS_PUBLIC", subject: "CHILD", titleEn: "Photos and videos in public", titleAr: "الصور ومقاطع الفيديو في المواد العامة" },
  { key: "LIVE_RECORDING", subject: "CHILD", titleEn: "Recording of live classes", titleAr: "تسجيل الحصص المباشرة" },
  { key: "WHATSAPP", subject: "GUARDIAN", titleEn: "WhatsApp messages", titleAr: "رسائل واتساب" },
  { key: "NEWS_OFFERS", subject: "GUARDIAN", titleEn: "News and offers", titleAr: "الأخبار والعروض" },
  { key: "AI_HELPER", subject: "CHILD", titleEn: "AI study helper", titleAr: "مساعد الدراسة الذكي" },
]

export function consentKind(key: string): ConsentKind | undefined {
  return CONSENT_KINDS.find((k) => k.key === key)
}

/** The school's text for a kind: the newest saved version, or version 1 of
 *  the built-in bilingual text when the school has not written its own. */
export async function consentTextFor(schoolId: string, kind: string): Promise<{ version: number; textEn: string; textAr: string }> {
  const defaults: Record<string, { textEn: string; textAr: string }> = {
    PHOTOS_INTERNAL: {
      textEn: "The school may photograph or film my child for use inside the school only — classroom walls, internal displays and the school's own systems.",
      textAr: "تسمح للمدرسة بتصوير طفلي أو تصويره بالفيديو للاستخدام داخل المدرسة فقط — جدران الصفوف والعرض الداخلي وأنظمة المدرسة نفسها.",
    },
    PHOTOS_PUBLIC: {
      textEn: "The school may publish photos or videos of my child outside the school — the public website, social media and printed material.",
      textAr: "تسمح للمدرسة بنشر صور طفلي أو مقاطع فيديو له خارج المدرسة — الموقع العام وحسابات التواصل والمواد المطبوعة.",
    },
    AI_HELPER: {
      textEn: "My child may use the AI study helper: their study questions, written or spoken, and the school's coach context go to the AI company the school contracted, under its privacy terms. When my child uses the microphone, for a question or for pronunciation practice, the recording of their voice goes to a speech company too, which turns it into text.",
      textAr: "يُسمح لطفلي باستخدام مساعد الدراسة الذكي: تذهب أسئلته الدراسية، المكتوبة والمنطوقة، وسياق التوجيه من المدرسة إلى شركة الذكاء الاصطناعي المتعاقد معها المدرسة وفق شروط الخصوصية الخاصة بها. وعند استخدام الميكروفون، لطرح سؤال أو للتدرب على النطق، يذهب التسجيل الصوتي أيضًا إلى شركة تحوّل الكلام إلى نص.",
    },
    LIVE_RECORDING: {
      textEn: "A live class my child takes part in may be recorded and kept for watching again inside the school.",
      textAr: "يجوز تسجيل الحصص المباشرة التي يشارك فيها طفلي والاحتفاظ بالتسجيل لإعادة مشاهدتها داخل المدرسة.",
    },
    WHATSAPP: {
      textEn: "The school may send me messages about my child on WhatsApp.",
      textAr: "تسمح للمدرسة بإرسال رسائل حول طفلي إليّ على واتساب.",
    },
    NEWS_OFFERS: {
      textEn: "The school may send me news and offers — events, activities and service announcements.",
      textAr: "تسمح للمدرسة بإرسال الأخبار والعروض إليّ — الفعاليات والأنشطة والإعلانات الخدمية.",
    },
  }
  const latest = await db.consentText.findFirst({
    where: { schoolId, kind },
    orderBy: { version: "desc" },
  })
  if (latest) return { version: latest.version, textEn: latest.textEn, textAr: latest.textAr }
  return { version: 1, textEn: defaults[kind]?.textEn ?? "", textAr: defaults[kind]?.textAr ?? "" }
}

export interface ConsentState {
  value: ConsentValue
  /** unanswered | answered | disagreed — why the value is what it is. */
  decided: "unanswered" | "answered" | "disagreed"
}

/** The guardians of a child whose link is NOT blocked, with their user ids. */
async function activeGuardiansOf(studentId: string): Promise<{ guardianId: string; userId: string | null }[]> {
  const links = await db.studentGuardian.findMany({
    where: { studentId, accessBlocked: false },
    select: { guardianId: true, guardian: { select: { userId: true } } },
  })
  return links.map((l) => ({ guardianId: l.guardianId, userId: l.guardian.userId }))
}

/** True when the guardian may still answer at all: a guardian blocked from
 *  ANY child loses the voice entirely — they cannot answer, and their
 *  earlier answers stop counting (the spec's blanket rule, the safe side). */
export async function guardianCanAnswer(userId: string): Promise<boolean> {
  const guardian = await db.guardian.findUnique({ where: { userId }, select: { id: true } })
  if (!guardian) return false
  const links = await db.studentGuardian.findMany({ where: { guardianId: guardian.id }, select: { accessBlocked: true } })
  if (links.length === 0) return false
  return links.every((l) => !l.accessBlocked)
}

/** The newest answer one guardian gave for one kind at one text version. */
async function newestAnswer(guardianId: string, kind: string, version: number, studentId?: string | null): Promise<ConsentValue | null> {
  const row = await db.consentAnswer.findFirst({
    where: { guardianId, kind, textVersion: version, ...(studentId ? { studentId } : {}) },
    orderBy: { createdAt: "desc" },
    select: { value: true },
  })
  return (row?.value as ConsentValue) ?? null
}

/** The effective consent state for ONE child and one CHILD-kind. */
export async function effectiveChildConsent(studentId: string, kind: string): Promise<ConsentState & { version: number }> {
  const { version } = await consentTextFor((await db.student.findUnique({ where: { id: studentId }, select: { schoolId: true } }))?.schoolId ?? "", kind)
  const guardians = await activeGuardiansOf(studentId)
  if (guardians.length === 0) return { value: "NO", decided: "unanswered", version }
  const answers: (ConsentValue | null)[] = []
  for (const g of guardians) {
    answers.push(await newestAnswer(g.guardianId, kind, version, studentId))
  }
  const given = answers.filter((a): a is ConsentValue => a !== null)
  if (given.length === 0) return { value: "NO", decided: "unanswered", version }
  if (given.some((a) => a === "YES") && given.some((a) => a === "NO")) return { value: "NO", decided: "disagreed", version }
  if (given.every((a) => a === "YES") && given.length === guardians.length) return { value: "YES", decided: "answered", version }
  // Any guardian without an answer counts as NO: one YES alone never wins.
  return { value: "NO", decided: given.some((a) => a === "NO") ? "disagreed" : "unanswered", version }
}

/** The effective consent state for a guardian's OWN kind. A guardian blocked
 *  from any child has no voice: their answers stop counting. */
export async function effectiveGuardianConsent(guardianId: string, kind: string): Promise<ConsentState & { version: number }> {
  const school = await db.school.findFirst({ select: { id: true } })
  const { version } = await consentTextFor(school?.id ?? "", kind)
  const links = await db.studentGuardian.findMany({ where: { guardianId }, select: { accessBlocked: true } })
  if (links.length === 0 || links.some((l) => l.accessBlocked)) {
    return { value: "NO", decided: "unanswered", version }
  }
  const answer = await newestAnswer(guardianId, kind, version)
  return answer ? { value: answer, decided: "answered", version } : { value: "NO", decided: "unanswered", version }
}

/** The guardian row for a session user. */
export async function guardianIdForUser(userId: string): Promise<string | null> {
  return (await db.guardian.findUnique({ where: { userId }, select: { id: true } }))?.id ?? null
}

/** How many consent questions are waiting for this parent (children's kinds
 *  without their answer + their own two kinds), for the start-page badge. */
export async function waitingQuestionsForParent(userId: string): Promise<number> {
  const guardian = await db.guardian.findUnique({ where: { userId }, select: { id: true } })
  if (!guardian) return 0
  const school = await db.school.findFirst({ select: { id: true } })
  const childKinds = CONSENT_KINDS.filter((k) => k.subject === "CHILD")
  const guardianKinds = CONSENT_KINDS.filter((k) => k.subject === "GUARDIAN")
  const links = await db.studentGuardian.findMany({ where: { guardianId: guardian.id, accessBlocked: false }, select: { studentId: true } })
  let waiting = 0
  for (const kind of childKinds) {
    const { version } = await consentTextFor(school?.id ?? "", kind.key)
    for (const link of links) {
      const mine = await newestAnswer(guardian.id, kind.key, version, link.studentId)
      if (!mine) waiting += 1
    }
  }
  for (const kind of guardianKinds) {
    const { version } = await consentTextFor(school?.id ?? "", kind.key)
    const mine = await newestAnswer(guardian.id, kind.key, version)
    if (!mine) waiting += 1
  }
  return waiting
}

export interface GatedRecipient {
  userId: string | null
  // L1.6: the guardian row's id when known — a guardian without an account
  // still has a paper consent the gate must find.
  guardianId?: string | null
  phone: string | null
}

export interface GateOutcome<T extends GatedRecipient> {
  allowed: T[]
  excluded: { recipient: T; reason: "NO_CONSENT" | "NO_PHONE" }[]
}

/**
 * THE WhatsApp gate — every sender of a WHATSAPP message (broadcast, test
 * send to a guardian, absence messages) asks here. Guardians who did not
 * say yes (not answered counts as no, and a guardian blocked everywhere
 * stops counting) are left out. SMS stays as it is.
 */
export async function gateWhatsappRecipients<T extends GatedRecipient>(recipients: T[]): Promise<GateOutcome<T>> {
  const allowed: T[] = []
  const excluded: GateOutcome<T>["excluded"] = []
  const cache = new Map<string, boolean>()
  for (const r of recipients) {
    if (!r.phone || !r.phone.trim()) {
      excluded.push({ recipient: r, reason: "NO_PHONE" })
      continue
    }
    let ok: boolean
    // L1.6: the consent is found by the guardian row's id when the caller
    // carries it — a guardian without a user account can have a paper
    // answer. Otherwise it is found through the user id as before.
    const cacheKey = r.guardianId ?? `u:${r.userId ?? ""}`
    if (!r.userId && !r.guardianId) {
      ok = false
    } else if (cache.has(cacheKey)) {
      ok = cache.get(cacheKey) as boolean
    } else {
      let gid = r.guardianId ?? null
      if (!gid && r.userId) gid = await guardianIdForUser(r.userId)
      if (!gid) {
        ok = false
      } else {
        const state = await effectiveGuardianConsent(gid, "WHATSAPP")
        ok = state.value === "YES"
      }
      cache.set(cacheKey, ok)
    }
    if (ok) allowed.push(r)
    else excluded.push({ recipient: r, reason: "NO_CONSENT" })
  }
  return { allowed, excluded }
}

/** How many students in a class (or the school) hold no recording consent —
 *  shown when a live class is created. */
export async function recordingConsentCounts(studentIds: string[]): Promise<{ yes: number; missing: number }> {
  let yes = 0
  let missing = 0
  for (const id of studentIds) {
    const state = await effectiveChildConsent(id, "LIVE_RECORDING")
    if (state.value === "YES") yes += 1
    else missing += 1
  }
  return { yes, missing }
}

// ─── L1.5: who may see consent states, and at what scope ───

import { staffHasPermission } from "@/lib/student-access"
import { studentAccess } from "@/lib/student-access"
import { getParentChildren } from "@/lib/portal"

export type ConsentsScope = "ALL" | "OWN_PUPILS" | "FAMILY" | "SELF" | "REFUSED"

/** L1.5: the visibility rule for consent states.
 *  - guardians:manage (staff roles) and PRINCIPAL: the whole school;
 *  - a TEACHER (or any other staff role holding students:read without
 *    guardians:manage): their own pupils only, by studentAccess;
 *  - a PARENT: their unblocked children (getParentChildren);
 *  - a STUDENT: their own state only;
 *  - everybody else (accountant, librarian, health officer…): refused.
 * `viewer` is { sub, roles }; returns the scope and, for OWN_PUPILS and
 * FAMILY, the student ids the caller may see. */
export async function consentsScope(viewer: { sub: string; roles: string[] }): Promise<{ scope: ConsentsScope; studentIds: string[] | "all" }> {
  const roles = viewer.roles
  // Staff gate first: the PARENT role of a staff-parent never widens this.
  if (roles.some((r) => r !== "STUDENT" && r !== "PARENT")) {
    // L1.5: the PRINCIPAL and the roles holding guardians:manage see the
    // whole school; a TEACHER (the only staff role left holding
    // students:read) sees their own pupils; the accountant, the librarian,
    // the health officer and every other staff role are refused.
    if (roles.includes("PRINCIPAL") || staffHasPermission(roles, "guardians:manage")) {
      return { scope: "ALL", studentIds: "all" }
    }
    const staffRoles = roles.filter((r) => r !== "STUDENT" && r !== "PARENT")
    const holders = staffRoles.filter((r) => r === "TEACHER")
    if (staffRoles.length > 0 && holders.length === staffRoles.length) {
      const access = await studentAccess({ sub: viewer.sub, roles }, "students:read")
      return { scope: "OWN_PUPILS", studentIds: access.all ? "all" : access.studentIds }
    }
    return { scope: "REFUSED", studentIds: [] }
  }
  if (roles.includes("PARENT")) {
    const children = await getParentChildren(viewer.sub)
    return { scope: "FAMILY", studentIds: children.map((c) => c.studentId) }
  }
  if (roles.includes("STUDENT")) {
    const self = await db.student.findUnique({ where: { userId: viewer.sub }, select: { id: true } })
    return { scope: "SELF", studentIds: self ? [self.id] : [] }
  }
  return { scope: "REFUSED", studentIds: [] }
}

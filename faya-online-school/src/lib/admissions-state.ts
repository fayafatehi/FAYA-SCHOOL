// Admission application lifecycle state machine.
// NEW -> UNDER_REVIEW -> INTERVIEW -> APPROVED | REJECTED; APPROVED -> ENROLLED (via enrollment conversion).
// T2: UNDER_REVIEW, INTERVIEW and APPROVED may go to WAITING (قائمة الانتظار —
// the grade has no free seat); WAITING goes to APPROVED or REJECTED when a
// seat frees up. Staff may take somebody else first — nothing moves by itself.

export const ADMISSION_STATUSES = [
  "NEW",
  "UNDER_REVIEW",
  "INTERVIEW",
  "APPROVED",
  "REJECTED",
  "ENROLLED",
  "WAITING",
] as const

export type AdmissionStatus = (typeof ADMISSION_STATUSES)[number]

const TRANSITIONS: Record<AdmissionStatus, AdmissionStatus[]> = {
  NEW: ["UNDER_REVIEW", "REJECTED"],
  UNDER_REVIEW: ["INTERVIEW", "APPROVED", "REJECTED", "WAITING"],
  INTERVIEW: ["APPROVED", "REJECTED", "WAITING"],
  APPROVED: ["ENROLLED", "REJECTED", "WAITING"],
  REJECTED: [],
  ENROLLED: [],
  WAITING: ["APPROVED", "REJECTED"],
}

export function canTransition(from: AdmissionStatus, to: AdmissionStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false
}

export function allowedNextStatuses(from: AdmissionStatus): AdmissionStatus[] {
  return TRANSITIONS[from] ?? []
}

export function isAdmissionStatus(v: string): v is AdmissionStatus {
  return (ADMISSION_STATUSES as readonly string[]).includes(v)
}

/**
 * Dictionary key for an admission status label: the enum value converted to
 * camelCase and prefixed with "status" (e.g. UNDER_REVIEW -> "statusUnderReview",
 * NEW -> "statusNew") matching the keys defined in the i18n dictionaries.
 */
export function admissionStatusLabelKey(s: AdmissionStatus): string {
  const camel = s
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("")
  return `status${camel}`
}

/** Returns an error message when the transition is invalid, or null when valid. */
export function transitionError(from: string, to: string): string | null {
  if (!isAdmissionStatus(from) || !isAdmissionStatus(to)) {
    return "Unknown admission status"
  }
  if (from === to) return "Application is already in this status"
  if (!canTransition(from, to)) {
    return `Cannot move application from ${from} to ${to}`
  }
  return null
}

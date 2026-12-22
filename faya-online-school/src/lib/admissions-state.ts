// Admission application lifecycle state machine.
// NEW -> UNDER_REVIEW -> INTERVIEW -> APPROVED | REJECTED; APPROVED -> ENROLLED (via enrollment conversion).

export const ADMISSION_STATUSES = [
  "NEW",
  "UNDER_REVIEW",
  "INTERVIEW",
  "APPROVED",
  "REJECTED",
  "ENROLLED",
] as const

export type AdmissionStatus = (typeof ADMISSION_STATUSES)[number]

const TRANSITIONS: Record<AdmissionStatus, AdmissionStatus[]> = {
  NEW: ["UNDER_REVIEW", "REJECTED"],
  UNDER_REVIEW: ["INTERVIEW", "APPROVED", "REJECTED"],
  INTERVIEW: ["APPROVED", "REJECTED"],
  APPROVED: ["ENROLLED", "REJECTED"],
  REJECTED: [],
  ENROLLED: [],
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

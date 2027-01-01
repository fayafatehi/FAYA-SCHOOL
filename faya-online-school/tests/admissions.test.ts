import {
  canTransition,
  allowedNextStatuses,
  isAdmissionStatus,
  transitionError,
  admissionStatusLabelKey,
  ADMISSION_STATUSES,
} from "@/lib/admissions-state"
import enDict from "@/lib/i18n/dictionaries/en"

describe("admission lifecycle state machine", () => {
  it("exposes the seven pipeline statuses (T2 added WAITING)", () => {
    expect(ADMISSION_STATUSES).toEqual(["NEW", "UNDER_REVIEW", "INTERVIEW", "APPROVED", "REJECTED", "ENROLLED", "WAITING"])
  })

  it("allows the happy path NEW -> UNDER_REVIEW -> INTERVIEW -> APPROVED -> ENROLLED", () => {
    expect(canTransition("NEW", "UNDER_REVIEW")).toBe(true)
    expect(canTransition("UNDER_REVIEW", "INTERVIEW")).toBe(true)
    expect(canTransition("UNDER_REVIEW", "APPROVED")).toBe(true)
    expect(canTransition("INTERVIEW", "APPROVED")).toBe(true)
    expect(canTransition("APPROVED", "ENROLLED")).toBe(true)
  })

  it("allows rejection from any open stage but not from terminal ones", () => {
    expect(canTransition("NEW", "REJECTED")).toBe(true)
    expect(canTransition("UNDER_REVIEW", "REJECTED")).toBe(true)
    expect(canTransition("INTERVIEW", "REJECTED")).toBe(true)
    expect(canTransition("APPROVED", "REJECTED")).toBe(true)
    expect(canTransition("REJECTED", "NEW")).toBe(false)
    expect(canTransition("ENROLLED", "REJECTED")).toBe(false)
  })

  it("forbids skipping pipeline stages", () => {
    expect(canTransition("NEW", "APPROVED")).toBe(false)
    expect(canTransition("NEW", "ENROLLED")).toBe(false)
    expect(canTransition("INTERVIEW", "ENROLLED")).toBe(false)
    expect(canTransition("REJECTED", "APPROVED")).toBe(false)
  })

  it("lists no next statuses for terminal stages", () => {
    expect(allowedNextStatuses("REJECTED")).toEqual([])
    expect(allowedNextStatuses("ENROLLED")).toEqual([])
  })

  it("validates status strings", () => {
    expect(isAdmissionStatus("APPROVED")).toBe(true)
    expect(isAdmissionStatus("BANANA")).toBe(false)
  })

  it("returns readable transition errors", () => {
    expect(transitionError("NEW", "APPROVED")).toContain("Cannot move")
    expect(transitionError("NEW", "NEW")).toContain("already in this status")
    expect(transitionError("X", "APPROVED")).toContain("Unknown admission status")
    expect(transitionError("NEW", "UNDER_REVIEW")).toBeNull()
  })

  it("builds a dictionary label key for every status", () => {
    expect(admissionStatusLabelKey("NEW")).toBe("statusNew")
    expect(admissionStatusLabelKey("UNDER_REVIEW")).toBe("statusUnderReview")
    expect(admissionStatusLabelKey("INTERVIEW")).toBe("statusInterview")
    expect(admissionStatusLabelKey("APPROVED")).toBe("statusApproved")
    expect(admissionStatusLabelKey("REJECTED")).toBe("statusRejected")
    expect(admissionStatusLabelKey("ENROLLED")).toBe("statusEnrolled")
    for (const s of ADMISSION_STATUSES) {
      expect(enDict.admissions[admissionStatusLabelKey(s) as keyof typeof enDict.admissions]).toBeTruthy()
    }
  })
})

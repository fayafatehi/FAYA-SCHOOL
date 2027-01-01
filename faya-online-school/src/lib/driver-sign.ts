// L4.1: the handover body the DRIVER SCREEN builds — in one exported
// function so the tests post exactly what the screen posts. The field is
// `driverKey` (the server's name — the screen once sent `deviceKey` and
// every save answered 422), the record carries `capturedAt` (the time the
// handover was made, which a queued record keeps forever), and the person
// is either a pickup-list entry or the school's phone authorization with
// the staff member chosen from the server's own list.

export interface DriverSignSelection {
  studentId: string
  direction: "PICKUP" | "DROPOFF"
  signedByName: string
  stopName?: string | null
  signatureData: string
  capturedAt: string
  /** The chosen pickup-list entry (a guardian link id or a pickup person id). */
  pickupPersonId?: string
  /** Somebody not on the list, allowed by the school over the phone. */
  allowedByPhone?: boolean
  allowedByStaffId?: string
}

export function buildSignBody(driverKey: string, selection: DriverSignSelection): Record<string, unknown> {
  return {
    driverKey,
    studentId: selection.studentId,
    direction: selection.direction,
    signedByName: selection.signedByName,
    stopName: selection.stopName ?? undefined,
    signatureData: selection.signatureData,
    capturedAt: selection.capturedAt,
    pickupPersonId: selection.pickupPersonId,
    allowedByPhone: selection.allowedByPhone || undefined,
    allowedByStaffId: selection.allowedByStaffId,
  }
}

/** True when sending the same record again can never succeed: refused, already
 *  there, or not acceptable. An expired key (401), too many requests (429), a
 *  busy server (5xx) or no connection (0) can be over in a minute. */
export function isFinalRefusal(status: number): boolean {
  return status === 403 || status === 409 || status === 422
}

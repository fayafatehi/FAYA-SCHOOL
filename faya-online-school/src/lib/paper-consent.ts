/** The body the paper answer form sends, in one function that the screen and
 *  the tests share. Null while something is not chosen yet: nobody is taken
 *  silently, the guardian least of all. */
export interface PaperConsentForm {
  studentId: string
  kind: string
  value: string
  guardianId: string
}

export function buildPaperConsentBody(form: PaperConsentForm): PaperConsentForm | null {
  if (!form.studentId || !form.kind || !form.value || !form.guardianId) return null
  return { kind: form.kind, value: form.value, studentId: form.studentId, guardianId: form.guardianId }
}

// Bodies the finance screens send, in one place: a test for a screen's request
// must send exactly what the screen builds, so both use these functions.

export interface HandInvoiceItemForm {
  description: string
  quantity: number
  unitAmount: number
  feeTypeId: string
}

export interface HandInvoiceForm {
  studentId: string
  dueDate: string
  discount: number | string
  discountReason: string
  /** M1: the school year the invoice bills — "" bills by issue date instead. */
  academicYearId: string
  items: HandInvoiceItemForm[]
}

/**
 * The exact body POST /api/v1/finance?kind=invoice receives from the
 * hand-written invoice form: empty strings for the optional fields, the
 * discount as a number, and only the item lines that carry a description and
 * an amount. The screen and the tests both call this.
 */
export function buildInvoiceBody(form: HandInvoiceForm) {
  return {
    studentId: form.studentId,
    dueDate: form.dueDate || "",
    discount: Number(form.discount) || 0,
    discountReason: form.discountReason.trim(),
    academicYearId: form.academicYearId || "",
    items: form.items.filter((i) => i.description && i.unitAmount > 0),
  }
}

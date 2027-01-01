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
  /** M4: split the new invoice into instalments right away. */
  instalments?: { count: number; firstDueDate: string; intervalDays?: number }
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
    ...(form.instalments ? { instalments: form.instalments } : {}),
    items: form.items.filter((i) => i.description && i.unitAmount > 0),
  }
}

export interface PaymentForm {
  invoiceId: string
  amount: number | string
  method: string
  /** Required for WALLET and BANK_TRANSFER — the server refuses without one. */
  reference?: string
  /** M2: the school wallet the money was sent to (method WALLET). */
  walletId?: string
  /** M2: book the same reference again on purpose (one transfer, two children). */
  sameTransfer?: boolean
}

/**
 * The exact body POST /api/v1/finance receives from the record-payment form.
 * The screen and the tests both call this.
 */
export function buildPaymentBody(form: PaymentForm) {
  return {
    invoiceId: form.invoiceId,
    amount: Number(form.amount),
    method: form.method,
    reference: form.reference?.trim() ?? "",
    walletId: form.walletId || undefined,
    sameTransfer: form.sameTransfer || undefined,
  }
}

export interface IntentForm {
  invoiceId: string
  amount: number | string
  method: string
  reference?: string
  walletId?: string
}

/**
 * The exact body POST /api/v1/online-payments/intents receives from the
 * family's pay page. The screen and the tests both call this.
 */
export function buildIntentBody(form: IntentForm) {
  return {
    invoiceId: form.invoiceId,
    amount: Number(form.amount),
    method: form.method,
    ...(form.reference?.trim() ? { reference: form.reference.trim() } : {}),
    ...(form.walletId ? { walletId: form.walletId } : {}),
  }
}

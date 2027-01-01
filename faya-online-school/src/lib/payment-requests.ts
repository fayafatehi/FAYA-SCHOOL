// A settled invoice needs no payment requests any more. Whoever settles it (a
// payment, a confirmed request, a credit note) closes the requests that still
// wait, in the same transaction, and tells the family afterwards.
import type { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { sendInApp } from "@/lib/notify"

const WAITING = ["PENDING", "AWAITING_CONFIRMATION"]

/** Closes the waiting requests of an invoice and returns how many there were. */
export async function closeWaitingRequests(tx: Prisma.TransactionClient, invoiceId: string, exceptId?: string): Promise<number> {
  const closed = await tx.paymentIntent.updateMany({
    where: { invoiceId, status: { in: WAITING }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    data: { status: "CANCELLED" },
  })
  return closed.count
}

/**
 * The accounts of a child's family: the child's own and those of the
 * guardians. A guardian the school blocked from this child hears nothing.
 */
export async function familyUserIds(studentId: string): Promise<string[]> {
  const student = await db.student.findUnique({ where: { id: studentId }, select: { userId: true } })
  const links = await db.studentGuardian.findMany({
    where: { studentId, accessBlocked: false, guardian: { userId: { not: null } } },
    select: { guardian: { select: { userId: true } } },
  })
  return [...new Set([student?.userId, ...links.map((l) => l.guardian.userId)].filter((v): v is string => !!v))]
}

/** Says that the family's requests were closed. Document numbers only. */
export async function tellRequestsClosed(args: { studentId: string; invoiceNo: string; documentNo: string; cancelled: boolean }): Promise<void> {
  const userIds = await familyUserIds(args.studentId)
  if (userIds.length === 0) return
  const body = `${args.invoiceNo} · ${args.documentNo}`
  await sendInApp({
    userIds,
    title: args.cancelled ? "Invoice cancelled, your payment request was closed" : "Invoice settled, your payment request was closed",
    titleAr: args.cancelled ? "أُلغيت الفاتورة وأُغلق طلب الدفع" : "سُدّدت الفاتورة وأُغلق طلب الدفع",
    body,
    bodyAr: body,
    type: "INFO",
    link: "/portal/pay",
  })
}

/**
 * Pure data-shaping helpers for the Fees screen.
 * No react-native imports — this module is unit-tested with ts-jest.
 */
import type { TranslationKey } from '@/i18n/en';
import type { FeeInvoice } from './types';
import type { PillTone } from './tone';

/**
 * Invoice status values as stored by the backend (seed + finance flows):
 * ISSUED (unpaid, not yet due), PARTIALLY_PAID, PAID, OVERDUE.
 */
export type InvoiceStatusTone = Record<string, PillTone>;

const STATUS_TONES: InvoiceStatusTone = {
  PAID: 'info', // teal (primarySoft bg / primary fg)
  PARTIALLY_PAID: 'warn', // saffron
  OVERDUE: 'danger',
  ISSUED: 'neutral',
  CANCELLED: 'neutral', // M6: never counts toward the total
  DRAFT: 'warn', // M6: never counts toward the total
};

/** Color tone for an invoice status chip; unknown values stay neutral. */
export function invoiceStatusTone(status: string | null | undefined): PillTone {
  const key = String(status ?? '').trim().toUpperCase();
  return STATUS_TONES[key] ?? 'neutral';
}

const STATUS_KEYS: Record<string, TranslationKey> = {
  PAID: 'fees.status.PAID',
  PARTIALLY_PAID: 'fees.status.PARTIALLY_PAID',
  ISSUED: 'fees.status.ISSUED',
  OVERDUE: 'fees.status.OVERDUE',
  CANCELLED: 'fees.status.CANCELLED',
  DRAFT: 'fees.status.DRAFT',
};

/** Localized label key for an invoice status; null falls back to the raw code. */
export function invoiceStatusKey(status: string | null | undefined): TranslationKey | null {
  const key = String(status ?? '').trim().toUpperCase();
  return STATUS_KEYS[key] ?? null;
}

/** Payment methods observed across the backend (seed uses CASH/BANK_TRANSFER/CARD; receipts may be MANUAL; M2 adds WALLET). */
const METHOD_KEYS: Record<string, TranslationKey> = {
  CASH: 'fees.method.CASH',
  BANK_TRANSFER: 'fees.method.BANK_TRANSFER',
  CARD: 'fees.method.CARD',
  CHEQUE: 'fees.method.CHEQUE',
  ONLINE: 'fees.method.ONLINE',
  MANUAL: 'fees.method.MANUAL',
  WALLET: 'fees.method.WALLET',
};

/** Localized label key for a payment method; null falls back to the raw code. */
export function paymentMethodKey(method: string | null | undefined): TranslationKey | null {
  const key = String(method ?? '').trim().toUpperCase();
  return METHOD_KEYS[key] ?? null;
}

/**
 * Outstanding amount on one invoice: the unpaid part of the total.
 * Overpayments (negative balance) never count as credit toward other invoices.
 */
export function invoiceOutstanding(invoice: Pick<FeeInvoice, 'balance'>): number {
  const balance = Number(invoice?.balance ?? 0);
  if (!Number.isFinite(balance) || balance <= 0) return 0;
  return Math.round(balance * 100) / 100;
}

/** M6: invoices with these statuses never count toward the outstanding total. */
const EXCLUDED_FROM_TOTAL: ReadonlyArray<string> = ['CANCELLED', 'DRAFT'];

/** Total outstanding across a set of invoices (sum of positive balances). */
export function outstandingTotal(
  invoices: ReadonlyArray<Pick<FeeInvoice, 'balance' | 'status'>> | null | undefined,
): number {
  const total = (invoices ?? []).reduce((sum, invoice) => {
    const status = String((invoice as { status?: string }).status ?? '').trim().toUpperCase();
    if (EXCLUDED_FROM_TOTAL.includes(status)) return sum;
    return sum + invoiceOutstanding(invoice);
  }, 0);
  return Math.round(total * 100) / 100;
}

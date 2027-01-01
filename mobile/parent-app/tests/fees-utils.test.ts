/**
 * Fees shaping helpers: outstanding math, status color mapping, localized
 * label keys, payment methods — plus the invoice/payment payload normalizers.
 */
import {
  invoiceOutstanding,
  invoiceStatusKey,
  invoiceStatusTone,
  outstandingTotal,
  paymentMethodKey,
} from '@/lib/fees-utils';
import { normalizeFees } from '@/lib/normalize';

describe('invoiceOutstanding', () => {
  it('returns the positive balance as-is', () => {
    expect(invoiceOutstanding({ balance: 1250 })).toBe(1250);
    expect(invoiceOutstanding({ balance: 0 })).toBe(0);
    expect(invoiceOutstanding({ balance: 0.01 })).toBe(0.01);
  });

  it('clamps overpaid (negative) balances to zero', () => {
    expect(invoiceOutstanding({ balance: -200 })).toBe(0);
  });

  it('treats missing or non-numeric balances as zero', () => {
    expect(invoiceOutstanding({ balance: Number.NaN })).toBe(0);
    expect(invoiceOutstanding({} as { balance: number })).toBe(0);
  });
});

describe('outstandingTotal', () => {
  it('sums the unpaid part across invoices', () => {
    expect(
      outstandingTotal([{ balance: 500, status: 'ISSUED' }, { balance: 0, status: 'ISSUED' }, { balance: 250.5, status: 'ISSUED' }]),
    ).toBe(750.5);
  });

  it('never counts overpaid invoices as credit', () => {
    expect(outstandingTotal([{ balance: 500, status: 'ISSUED' }, { balance: -300, status: 'ISSUED' }])).toBe(500);
  });

  it('rounds floating point drift to 2 decimals', () => {
    expect(outstandingTotal([{ balance: 0.1, status: 'ISSUED' }, { balance: 0.2, status: 'ISSUED' }])).toBe(0.3);
  });

  it('handles null and empty lists', () => {
    expect(outstandingTotal(null)).toBe(0);
    expect(outstandingTotal([])).toBe(0);
  });

  it('M6: leaves CANCELLED and DRAFT invoices out of the total', () => {
    expect(
      outstandingTotal([
        { balance: 500, status: 'ISSUED' },
        { balance: 300, status: 'CANCELLED' },
        { balance: 200, status: 'DRAFT' },
        { balance: 100, status: 'PARTIALLY_PAID' },
      ]),
    ).toBe(600);
    // Case-insensitive on whatever the server sends.
    expect(
      outstandingTotal([{ balance: 100, status: 'cancelled' }, { balance: 50, status: 'draft' }]),
    ).toBe(0);
  });
});

describe('invoiceStatusTone (color coding)', () => {
  it('maps PAID to the teal (info) tone', () => {
    expect(invoiceStatusTone('PAID')).toBe('info');
  });

  it('maps PARTIALLY_PAID to the saffron (warn) tone', () => {
    expect(invoiceStatusTone('PARTIALLY_PAID')).toBe('warn');
  });

  it('maps OVERDUE to the danger tone', () => {
    expect(invoiceStatusTone('OVERDUE')).toBe('danger');
  });

  it('maps ISSUED (unpaid, not due) to neutral', () => {
    expect(invoiceStatusTone('ISSUED')).toBe('neutral');
  });

  it('is case-insensitive and falls back to neutral for unknown values', () => {
    expect(invoiceStatusTone('paid')).toBe('info');
    expect(invoiceStatusTone('partially_paid')).toBe('warn');
    expect(invoiceStatusTone('SOMETHING_ELSE')).toBe('neutral');
    expect(invoiceStatusTone(null)).toBe('neutral');
    expect(invoiceStatusTone(undefined)).toBe('neutral');
    expect(invoiceStatusTone('')).toBe('neutral');
  });
});

describe('invoiceStatusKey / paymentMethodKey (localized labels)', () => {
  it('maps the four invoice statuses to dictionary keys', () => {
    expect(invoiceStatusKey('PAID')).toBe('fees.status.PAID');
    expect(invoiceStatusKey('PARTIALLY_PAID')).toBe('fees.status.PARTIALLY_PAID');
    expect(invoiceStatusKey('ISSUED')).toBe('fees.status.ISSUED');
    expect(invoiceStatusKey('OVERDUE')).toBe('fees.status.OVERDUE');
  });

  it('returns null for unknown statuses (UI echoes the raw code)', () => {
    expect(invoiceStatusKey('WEIRD')).toBeNull();
    expect(invoiceStatusKey(null)).toBeNull();
  });

  it('maps payment methods including MANUAL receipts', () => {
    expect(paymentMethodKey('CASH')).toBe('fees.method.CASH');
    expect(paymentMethodKey('BANK_TRANSFER')).toBe('fees.method.BANK_TRANSFER');
    expect(paymentMethodKey('CARD')).toBe('fees.method.CARD');
    expect(paymentMethodKey('MANUAL')).toBe('fees.method.MANUAL');
    expect(paymentMethodKey('CHEQUE')).toBe('fees.method.CHEQUE');
    // M2: the parent app shows a wallet payment with its own label.
    expect(paymentMethodKey('WALLET')).toBe('fees.method.WALLET');
  });

  it('returns null for unknown methods', () => {
    expect(paymentMethodKey('CRYPTO')).toBeNull();
    expect(paymentMethodKey('')).toBeNull();
    expect(paymentMethodKey(null)).toBeNull();
  });
});

describe('normalizeFees (payload shaping / balance math)', () => {
  it('keeps the API balance when present and coerces numbers', () => {
    const payload = normalizeFees({
      child: { studentId: 's1', fullName: 'Omar Ali' },
      invoices: [
        {
          id: 'i1',
          invoiceNo: 'INV-1',
          issueDate: '2026-12-23T04:00:47.567Z',
          dueDate: '2027-01-06T00:00:00.000Z',
          total: 2500,
          paid: 2500,
          balance: 0,
          status: 'PAID',
        },
      ],
      payments: [],
    });
    expect(payload.child.studentId).toBe('s1');
    expect(payload.invoices).toHaveLength(1);
    expect(payload.invoices[0].balance).toBe(0);
    expect(payload.invoices[0].status).toBe('PAID');
  });

  it('recomputes balance = total - paid when the API omits it', () => {
    const payload = normalizeFees({
      child: { studentId: 's1', fullName: 'Omar' },
      invoices: [{ id: 'i1', invoiceNo: 'INV-1', total: '395000', paid: '145000', status: 'PARTIALLY_PAID' }],
      payments: [],
    });
    expect(payload.invoices[0].total).toBe(395000);
    expect(payload.invoices[0].paid).toBe(145000);
    expect(payload.invoices[0].balance).toBe(250000);
  });

  it('normalizes payments (paidAt → createdAt fallback) and defaults numbers', () => {
    const payload = normalizeFees({
      child: { studentId: 's1', fullName: 'Omar' },
      invoices: [],
      payments: [
        {
          id: 'p1',
          receiptNo: 'RCP-1',
          amount: '2500',
          method: 'CARD',
          reference: null,
          paidAt: '2026-12-03T08:00:00.000Z',
        },
      ],
    });
    expect(payload.invoices).toEqual([]);
    expect(payload.payments[0]).toMatchObject({
      id: 'p1',
      receiptNo: 'RCP-1',
      amount: 2500,
      method: 'CARD',
      reference: null,
      createdAt: '2026-12-03T08:00:00.000Z',
    });
  });

  it('does not crash on garbage payloads', () => {
    const payload = normalizeFees(null);
    expect(payload.invoices).toEqual([]);
    expect(payload.payments).toEqual([]);
    expect(payload.child.studentId).toBe('');
  });
});

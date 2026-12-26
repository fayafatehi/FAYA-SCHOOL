/**
 * Appointment helpers: the parent transition guard (RESCHEDULED →
 * APPROVED|DECLINED is the ONLY allowed parent action), status labels/tones,
 * booking-form validation and the response-note clamp.
 */
import {
  APPOINTMENT_REASON_MAX,
  APPOINTMENT_RESPONSE_NOTE_MAX,
  appointmentStatusKey,
  appointmentStatusTone,
  clampResponseNote,
  parentActionsFor,
  validateAppointmentForm,
} from '@/lib/appointments-utils';
import { normalizeAppointment } from '@/lib/normalize';

describe('parentActionsFor (transition guard)', () => {
  it('allows APPROVE + DECLINE only for RESCHEDULED', () => {
    expect(parentActionsFor('RESCHEDULED')).toEqual(['approve', 'decline']);
    expect(parentActionsFor('rescheduled')).toEqual(['approve', 'decline']);
    expect(parentActionsFor(' Rescheduled ')).toEqual(['approve', 'decline']);
  });

  it('is read-only for every other status', () => {
    expect(parentActionsFor('PENDING')).toEqual([]);
    expect(parentActionsFor('APPROVED')).toEqual([]);
    expect(parentActionsFor('DECLINED')).toEqual([]);
    expect(parentActionsFor('COMPLETED')).toEqual([]);
  });

  it('never offers teacher-only transitions (reschedule proposal)', () => {
    // The teacher may propose a new time; the parent may not.
    const actions = parentActionsFor('PENDING');
    expect(actions).not.toContain('approve');
    expect(actions).not.toContain('decline');
  });

  it('is read-only for unknown, missing or malformed statuses', () => {
    expect(parentActionsFor('SOMETHING_ELSE')).toEqual([]);
    expect(parentActionsFor('')).toEqual([]);
    expect(parentActionsFor(null)).toEqual([]);
    expect(parentActionsFor(undefined)).toEqual([]);
  });
});

describe('appointment status labels and tones', () => {
  it('maps all five statuses to dictionary keys', () => {
    expect(appointmentStatusKey('PENDING')).toBe('appointments.status.PENDING');
    expect(appointmentStatusKey('APPROVED')).toBe('appointments.status.APPROVED');
    expect(appointmentStatusKey('DECLINED')).toBe('appointments.status.DECLINED');
    expect(appointmentStatusKey('RESCHEDULED')).toBe('appointments.status.RESCHEDULED');
    expect(appointmentStatusKey('COMPLETED')).toBe('appointments.status.COMPLETED');
    expect(appointmentStatusKey('WEIRD')).toBeNull();
  });

  it('maps the statuses to badge tones', () => {
    expect(appointmentStatusTone('PENDING')).toBe('warn');
    expect(appointmentStatusTone('APPROVED')).toBe('ok');
    expect(appointmentStatusTone('DECLINED')).toBe('danger');
    expect(appointmentStatusTone('RESCHEDULED')).toBe('info');
    expect(appointmentStatusTone('COMPLETED')).toBe('neutral');
    expect(appointmentStatusTone('WEIRD')).toBe('neutral');
    expect(appointmentStatusTone(null)).toBe('neutral');
  });
});

describe('validateAppointmentForm', () => {
  const futureIso = (offsetMs: number, nowMs: number) =>
    new Date(nowMs + offsetMs).toISOString();
  const NOW = Date.UTC(2026, 11, 24, 9, 0, 0); // 2026-12-24T09:00:00Z

  it('accepts a complete valid form', () => {
    const errors = validateAppointmentForm(
      {
        teacherId: 't1',
        preferredAt: futureIso(60 * 60 * 1000, NOW),
        reason: 'Discuss progress',
      },
      NOW,
    );
    expect(errors).toEqual({});
  });

  it('requires a teacher', () => {
    const errors = validateAppointmentForm(
      { teacherId: '', preferredAt: futureIso(60000, NOW), reason: 'Hello' },
      NOW,
    );
    expect(errors.teacherId).toBe('appointments.validation.teacher');
  });

  it('rejects missing, invalid or past preferredAt', () => {
    const missing = validateAppointmentForm({ teacherId: 't1', preferredAt: '', reason: 'x' }, NOW);
    expect(missing.preferredAt).toBe('appointments.validation.date');

    const past = validateAppointmentForm(
      { teacherId: 't1', preferredAt: new Date(NOW - 1000).toISOString(), reason: 'x' },
      NOW,
    );
    expect(past.preferredAt).toBe('appointments.validation.date');

    // Exactly now is not "in the future".
    const now = validateAppointmentForm(
      { teacherId: 't1', preferredAt: new Date(NOW).toISOString(), reason: 'x' },
      NOW,
    );
    expect(now.preferredAt).toBe('appointments.validation.date');

    const garbage = validateAppointmentForm({ teacherId: 't1', preferredAt: 'garbage', reason: 'x' }, NOW);
    expect(garbage.preferredAt).toBe('appointments.validation.date');
  });

  it('requires a reason within 1..500 characters (trimmed)', () => {
    const empty = validateAppointmentForm(
      { teacherId: 't1', preferredAt: futureIso(60000, NOW), reason: '   ' },
      NOW,
    );
    expect(empty.reason).toBe('appointments.validation.reason');

    const tooLong = validateAppointmentForm(
      {
        teacherId: 't1',
        preferredAt: futureIso(60000, NOW),
        reason: 'a'.repeat(APPOINTMENT_REASON_MAX + 1),
      },
      NOW,
    );
    expect(tooLong.reason).toBe('appointments.validation.reason');

    const boundaryOk = validateAppointmentForm(
      {
        teacherId: 't1',
        preferredAt: futureIso(60000, NOW),
        reason: 'a'.repeat(APPOINTMENT_REASON_MAX),
      },
      NOW,
    );
    expect(boundaryOk.reason).toBeUndefined();
  });
});

describe('clampResponseNote', () => {
  it('trims and clamps the decline note to 300 characters', () => {
    expect(clampResponseNote('  Not available  ')).toBe('Not available');
    expect(clampResponseNote('x'.repeat(APPOINTMENT_RESPONSE_NOTE_MAX + 10))).toHaveLength(
      APPOINTMENT_RESPONSE_NOTE_MAX,
    );
  });

  it('handles null-ish input', () => {
    expect(clampResponseNote('' as string)).toBe('');
  });
});

describe('normalizeAppointment (payload shaping)', () => {
  it('shapes the live API payload with teacher/parent/student refs', () => {
    const item = normalizeAppointment({
      id: 'a1',
      status: 'RESCHEDULED',
      preferredAt: '2026-12-31T00:47:12.894Z',
      proposedAt: '2027-01-02T09:30:00.000Z',
      reason: 'Discuss progress',
      responseNote: 'New time proposed',
      teacher: { id: 't1', fullName: 'Sara Ahmed', fullNameAr: 'سارة أحمد' },
      parent: { id: 'p1', name: 'Khalid Mohammed' },
      student: { id: 's1', fullName: 'Anas Zaid', fullNameAr: 'أنس زايد' },
      createdAt: '2026-12-24T00:47:13.112Z',
    });
    expect(item.status).toBe('RESCHEDULED');
    expect(item.teacher.fullNameAr).toBe('سارة أحمد');
    expect(item.parent.name).toBe('Khalid Mohammed');
    expect(item.student?.fullName).toBe('Anas Zaid');
    expect(parentActionsFor(item.status)).toEqual(['approve', 'decline']);
  });

  it('maps student to null when absent and defaults missing strings', () => {
    const item = normalizeAppointment({
      id: 'a2',
      status: 'PENDING',
      preferredAt: null,
      teacher: null,
      student: null,
    });
    expect(item.student).toBeNull();
    expect(item.reason).toBe('');
    expect(item.teacher.fullName).toBe('');
    expect(item.proposedAt).toBeNull();
    expect(parentActionsFor(item.status)).toEqual([]);
  });
});

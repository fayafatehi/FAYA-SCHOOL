/**
 * Pure helpers for the Appointments screen: the parent transition guard,
 * status labels/tones, and booking-form validation.
 * No react-native imports — this module is unit-tested with ts-jest.
 */
import type { TranslationKey } from '@/i18n/en';
import type { PillTone } from './tone';

/**
 * Actions the parent can take on an appointment. The backend transition map
 * (`allowedAppointmentTransitions(..., "PARENT")`) allows EXACTLY ONE thing:
 *   RESCHEDULED → APPROVED | DECLINED
 * (the parent answers a teacher's proposed new time). Everything else —
 * including PENDING — is read-only for parents.
 */
export type ParentAppointmentAction = 'approve' | 'decline';

const PARENT_ACTIONS: readonly ParentAppointmentAction[] = ['approve', 'decline'];

/** Allowed parent actions for an appointment status (case-insensitive). */
export function parentActionsFor(status: string | null | undefined): ParentAppointmentAction[] {
  const key = String(status ?? '').trim().toUpperCase();
  return key === 'RESCHEDULED' ? [...PARENT_ACTIONS] : [];
}

const STATUS_TONES: Record<string, PillTone> = {
  PENDING: 'warn',
  APPROVED: 'ok',
  DECLINED: 'danger',
  RESCHEDULED: 'info',
  COMPLETED: 'neutral',
};

/** Color tone for an appointment status badge; unknown values stay neutral. */
export function appointmentStatusTone(status: string | null | undefined): PillTone {
  const key = String(status ?? '').trim().toUpperCase();
  return STATUS_TONES[key] ?? 'neutral';
}

const STATUS_KEYS: Record<string, TranslationKey> = {
  PENDING: 'appointments.status.PENDING',
  APPROVED: 'appointments.status.APPROVED',
  DECLINED: 'appointments.status.DECLINED',
  RESCHEDULED: 'appointments.status.RESCHEDULED',
  COMPLETED: 'appointments.status.COMPLETED',
};

/** Localized label key for an appointment status; null falls back to the raw code. */
export function appointmentStatusKey(status: string | null | undefined): TranslationKey | null {
  const key = String(status ?? '').trim().toUpperCase();
  return STATUS_KEYS[key] ?? null;
}

// --------------------------------------------------------- form validation

export const APPOINTMENT_REASON_MAX = 500;
export const APPOINTMENT_RESPONSE_NOTE_MAX = 300;

export type AppointmentFormValues = {
  teacherId: string;
  /** ISO string or '' when not picked yet. */
  preferredAt: string;
  reason: string;
};

export type AppointmentFormErrors = {
  teacherId?: TranslationKey;
  preferredAt?: TranslationKey;
  reason?: TranslationKey;
};

/**
 * Booking-form validation (pure; `nowMs` injectable for tests):
 * - teacher required (teacherId non-empty)
 * - preferredAt must parse and be strictly in the future
 * - reason must be 1..500 characters after trimming
 */
export function validateAppointmentForm(
  values: AppointmentFormValues,
  nowMs: number = Date.now(),
): AppointmentFormErrors {
  const errors: AppointmentFormErrors = {};
  if (!values.teacherId || values.teacherId.trim().length === 0) {
    errors.teacherId = 'appointments.validation.teacher';
  }
  const date = values.preferredAt ? new Date(values.preferredAt) : null;
  if (!date || Number.isNaN(date.getTime()) || date.getTime() <= nowMs) {
    errors.preferredAt = 'appointments.validation.date';
  }
  const reason = (values.reason ?? '').trim();
  if (reason.length < 1 || reason.length > APPOINTMENT_REASON_MAX) {
    errors.reason = 'appointments.validation.reason';
  }
  return errors;
}

/** Response-note clamp for the DECLINE dialog (server caps at 300 chars). */
export function clampResponseNote(note: string): string {
  return (note ?? '').trim().slice(0, APPOINTMENT_RESPONSE_NOTE_MAX);
}

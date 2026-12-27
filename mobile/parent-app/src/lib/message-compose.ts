/**
 * Pure validators for the message compose form.
 * Bounds mirror the backend Zod schema exactly:
 *   recipientId: min 1 · subject: 1-150 (trimmed) · body: 1-4000 (trimmed)
 * No react-native imports — this module is unit-tested with ts-jest.
 */
import type { TranslationKey } from '@/i18n/en';

export const COMPOSE_SUBJECT_MAX = 150;
export const COMPOSE_BODY_MAX = 4000;

export type ComposeFormValues = {
  recipientId: string;
  subject: string;
  body: string;
};

export type ComposeFormErrors = {
  recipientId?: TranslationKey;
  subject?: TranslationKey;
  body?: TranslationKey;
};

/** Compose-form validation: empty recipient, subject 1-150, body 1-4000 (trimmed). */
export function validateCompose(values: ComposeFormValues): ComposeFormErrors {
  const errors: ComposeFormErrors = {};
  if (!values.recipientId || values.recipientId.trim().length === 0) {
    errors.recipientId = 'messages.validation.recipient';
  }
  const subject = (values.subject ?? '').trim();
  if (subject.length < 1 || subject.length > COMPOSE_SUBJECT_MAX) {
    errors.subject = 'messages.validation.subject';
  }
  const body = (values.body ?? '').trim();
  if (body.length < 1 || body.length > COMPOSE_BODY_MAX) {
    errors.body = 'messages.validation.body';
  }
  return errors;
}

/** True when the errors object is empty (form is submittable). */
export function composeFormValid(
  errors: ComposeFormErrors,
): errors is Record<string, never> {
  return Object.keys(errors).length === 0;
}

/**
 * Message compose validators: bounds mirror the backend Zod schema exactly
 * (recipientId min 1 · subject 1-150 trimmed · body 1-4000 trimmed).
 */
import {
  COMPOSE_BODY_MAX,
  COMPOSE_SUBJECT_MAX,
  composeFormValid,
  validateCompose,
} from '@/lib/message-compose';

const VALID = { recipientId: 'u1', subject: 'Hello', body: 'A short message.' };

describe('validateCompose', () => {
  it('accepts a complete valid form', () => {
    expect(validateCompose(VALID)).toEqual({});
    expect(composeFormValid(validateCompose(VALID))).toBe(true);
  });

  it('requires a recipient', () => {
    expect(validateCompose({ ...VALID, recipientId: '' }).recipientId).toBe(
      'messages.validation.recipient',
    );
    expect(validateCompose({ ...VALID, recipientId: '   ' }).recipientId).toBe(
      'messages.validation.recipient',
    );
  });

  it('requires a subject within 1..150 characters (trimmed)', () => {
    const empty = validateCompose({ ...VALID, subject: '' });
    expect(empty.subject).toBe('messages.validation.subject');

    const whitespaceOnly = validateCompose({ ...VALID, subject: '   ' });
    expect(whitespaceOnly.subject).toBe('messages.validation.subject');

    const tooLong = validateCompose({ ...VALID, subject: 'a'.repeat(COMPOSE_SUBJECT_MAX + 1) });
    expect(tooLong.subject).toBe('messages.validation.subject');

    const boundaryMax = validateCompose({ ...VALID, subject: 'a'.repeat(COMPOSE_SUBJECT_MAX) });
    expect(boundaryMax.subject).toBeUndefined();

    expect(COMPOSE_SUBJECT_MAX).toBe(150);
  });

  it('requires a body within 1..4000 characters (trimmed)', () => {
    const empty = validateCompose({ ...VALID, body: '' });
    expect(empty.body).toBe('messages.validation.body');

    const whitespaceOnly = validateCompose({ ...VALID, body: '\n\t ' });
    expect(whitespaceOnly.body).toBe('messages.validation.body');

    const tooLong = validateCompose({ ...VALID, body: 'x'.repeat(COMPOSE_BODY_MAX + 1) });
    expect(tooLong.body).toBe('messages.validation.body');

    const boundaryMax = validateCompose({ ...VALID, body: 'x'.repeat(COMPOSE_BODY_MAX) });
    expect(boundaryMax.body).toBeUndefined();

    expect(COMPOSE_BODY_MAX).toBe(4000);
  });

  it('reports every invalid field at once', () => {
    const errors = validateCompose({ recipientId: '', subject: '', body: '' });
    expect(Object.keys(errors).sort()).toEqual(['body', 'recipientId', 'subject']);
    expect(composeFormValid(errors)).toBe(false);
  });
});

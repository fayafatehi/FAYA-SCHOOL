/**
 * M3: hand-in and save payload contracts.
 *
 * P1: a question never answered on this phone is left out. Until then it went
 * out as '' and erased an answer given on the website.
 *
 * Fails on the old code: buildSavePayload dropped empty answers, so an erased
 * answer was never erased on the server, and there was no submit-outcome
 * resolver for a repeated hand-in (the server answers 404 "No active attempt"
 * when the first hand-in did arrive).
 */
import { buildSavePayload, resolveSubmitOutcome } from '@/lib/exam-utils';

const ids = ['q1', 'q2', 'q3'];

describe('buildSavePayload (save AND hand-in payloads)', () => {
  it('keeps erased answers as empty strings so the server erases them too', () => {
    // q1 had text once and the student erased it: the current value is '' and
    // the payload must still carry it, or the server keeps the old answer.
    const payload = buildSavePayload({ q1: '', q2: 'still here' }, ids);
    expect(payload).toEqual({ q1: '', q2: 'still here' });
  });

  it('leaves out a question this phone never answered (P1)', () => {
    expect(buildSavePayload({ q1: 'a' }, ids)).toEqual({ q1: 'a' });
  });

  it('still trims, caps at 5000 chars and drops unknown ids', () => {
    const payload = buildSavePayload(
      { q1: '  padded  ', q2: 'x'.repeat(5100), ghost: 'nope' },
      ids,
    );
    expect(payload.q1).toBe('padded');
    expect(payload.q2).toHaveLength(5000);
    expect(payload).not.toHaveProperty('ghost');
  });
});

describe('resolveSubmitOutcome (hand-in retry contract)', () => {
  it('treats a 404 on a repeated hand-in as already handed in', () => {
    const outcome = resolveSubmitOutcome(404);
    expect(outcome.handedIn).toBe(true);
    expect(outcome.retryable).toBe(false);
  });

  it('treats every other failure as retryable with the answers kept', () => {
    for (const status of [0, 403, 409, 500]) {
      const outcome = resolveSubmitOutcome(status);
      expect(outcome.handedIn).toBe(false);
      expect(outcome.retryable).toBe(true);
    }
    expect(resolveSubmitOutcome(null).retryable).toBe(true);
  });
});

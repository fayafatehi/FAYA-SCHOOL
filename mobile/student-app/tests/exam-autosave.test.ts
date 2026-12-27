/**
 * M3: the pure exam autosave controller used by the take screen.
 *
 * Fails on the old code: the screen's persistAnswers never effectively
 * cleared its dirty flag, so after the first answer it saved again about
 * every second until the exam ended, and the hand-in was marked before the
 * final save so the last typed answer never reached the server.
 */
import { createExamAutosave } from '@/lib/exam-autosave';

type Harness = {
  saves: Array<Record<string, string>>;
  statuses: Array<string>;
  controller: ReturnType<typeof createExamAutosave>;
  answers: Record<string, string>;
  failNextSave: () => void;
};

function makeHarness(options: { submitted?: () => boolean } = {}): Harness {
  jest.useFakeTimers();
  const answers: Record<string, string> = { q1: '', q2: '' };
  let confirmed: Record<string, string> = {};
  const saves: Array<Record<string, string>> = [];
  const statuses: Array<string> = [];
  let shouldFail = false;
  let failing = false;
  const controller = createExamAutosave({
    debounceMs: 800,
    getAnswers: () => answers,
    getConfirmed: () => confirmed,
    validIds: () => ['q1', 'q2'],
    isSubmitted: options.submitted ?? (() => false),
    save: async (payload) => {
      failing = shouldFail;
      shouldFail = false;
      if (failing) throw new Error('network down');
      saves.push({ ...payload });
      confirmed = { ...confirmed, ...payload };
    },
    onStatus: (status) => statuses.push(status),
    onError: () => {},
  });
  return {
    saves,
    statuses,
    controller,
    answers,
    failNextSave: () => {
      shouldFail = true;
    },
  };
}

afterEach(() => {
  jest.useRealTimers();
});

describe('autosave loop', () => {
  it('saves once after an edit and never again while nothing changes', async () => {
    const h = makeHarness();
    h.answers.q1 = 'first answer';
    h.controller.edit();
    await jest.advanceTimersByTimeAsync(800);
    await jest.advanceTimersByTimeAsync(5000);
    expect(h.saves).toHaveLength(1);
    expect(h.saves[0]).toEqual({ q1: 'first answer' });
    expect(h.statuses[h.statuses.length - 1]).toBe('saved');
  });

  it('sends only what the server has not confirmed (P1)', async () => {
    const h = makeHarness();
    h.answers.q1 = 'A';
    h.controller.edit();
    await h.controller.flush();
    h.answers.q2 = 'B';
    h.controller.edit();
    await h.controller.flush();
    expect(h.saves).toEqual([{ q1: 'A' }, { q2: 'B' }]);
  });

  it('sends nothing when an answer was changed and changed back (P1)', async () => {
    const h = makeHarness();
    h.controller.edit();
    await h.controller.flush();
    expect(h.saves).toEqual([]);
    expect(h.statuses.at(-1)).toBe('saved');
  });

  it('does not save at all when nothing changed', async () => {
    const h = makeHarness();
    await jest.advanceTimersByTimeAsync(5000);
    expect(h.saves).toHaveLength(0);
  });

  it('debounces bursts into one save and chains edits that land mid-flight', async () => {
    const h = makeHarness();
    h.answers.q1 = 'a';
    h.controller.edit();
    h.answers.q1 = 'ab';
    h.controller.edit();
    await jest.advanceTimersByTimeAsync(800);
    expect(h.saves).toHaveLength(1);
    // Edit during the in-flight save → exactly one chained save afterwards.
    h.answers.q2 = 'mid-flight edit';
    h.controller.edit();
    await jest.advanceTimersByTimeAsync(900);
    expect(h.saves).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(5000);
    expect(h.saves).toHaveLength(2);
    expect(h.saves[1]).toEqual({ q2: 'mid-flight edit' });
  });

  it('restores dirty on a failed save and flush retries it', async () => {
    const h = makeHarness();
    h.answers.q1 = 'keep me';
    h.controller.edit();
    h.failNextSave();
    await jest.advanceTimersByTimeAsync(800);
    expect(h.saves).toHaveLength(0);
    expect(h.statuses).toContain('error');
    await h.controller.flush();
    expect(h.saves).toHaveLength(1);
    expect(h.saves[0].q1).toBe('keep me');
  });

  it('stops saving once the attempt is submitted', async () => {
    const h = makeHarness({ submitted: () => true });
    h.answers.q1 = 'too late';
    h.controller.edit();
    await jest.advanceTimersByTimeAsync(5000);
    expect(h.saves).toHaveLength(0);
  });
});

describe('hand-in payload', () => {
  it('includes the answer typed just before the hand-in', async () => {
    const h = makeHarness();
    h.answers.q1 = 'earlier';
    h.controller.edit();
    h.answers.q2 = 'last-second answer';
    h.controller.edit(); // debounce still pending
    const payload = await h.controller.submitPayload();
    expect(payload).toEqual({ q1: 'earlier', q2: 'last-second answer' });
  });

  it('returns the full answers even when the final save fails', async () => {
    const h = makeHarness();
    h.answers.q1 = 'kept locally';
    h.controller.edit();
    h.failNextSave();
    const payload = await h.controller.submitPayload();
    expect(payload).toEqual({ q1: 'kept locally', q2: '' });
    expect(h.statuses).toContain('error');
  });
});

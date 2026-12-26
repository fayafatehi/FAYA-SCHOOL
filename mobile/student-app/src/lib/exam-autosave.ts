/**
 * Pure autosave controller for the exam take screen (M3).
 *
 * Rules (unit-tested with fake timers, no react/react-native imports):
 * - an edit marks the attempt dirty and schedules one debounced save;
 * - a save consumes the dirty flag BEFORE it starts, so a successful save
 *   with no new edits is never followed by another save (the old screen
 *   re-saved about every second because the flag was never cleared);
 * - edits landing while a save is in flight chain exactly one more save;
 * - a failed save restores the dirty flag (answers stay unconfirmed) and
 *   surfaces the error;
 * - once the attempt is handed in, no save may start;
 * - submitPayload() flushes the pending edit first and returns EVERY answer
 *   (erased ones included) so the hand-in carries the student's final state.
 */
export type AutosaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export type ExamAutosaveOptions = {
  debounceMs: number;
  /** Latest answers on the phone (the screen keeps them in a ref). */
  getAnswers: () => Record<string, string>;
  /** Question ids that belong to this attempt. */
  validIds: () => string[];
  /** True once the hand-in has been accepted or is being attempted. */
  isSubmitted: () => boolean;
  /** PATCH /attempt — throws on failure. */
  save: (payload: Record<string, string>) => Promise<void>;
  onStatus: (status: AutosaveStatus) => void;
  /** Save failure surfaced to the screen (EXAM_TIME_EXPIRED, network …). */
  onError: (error: unknown) => void;
};

export function createExamAutosave(options: ExamAutosaveOptions) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  let saving = false;

  function schedule(): void {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void run();
    }, options.debounceMs);
  }

  async function run(): Promise<boolean> {
    if (options.isSubmitted()) return true;
    if (!dirty || saving) return false;
    saving = true;
    dirty = false; // consume the flag now — never re-save without a new edit
    options.onStatus('saving');
    try {
      await options.save(buildPayload());
      if (dirty) {
        // Edits landed while the save was in flight: exactly one chained save.
        options.onStatus('dirty');
        schedule();
      } else {
        options.onStatus('saved');
      }
      return true;
    } catch (error) {
      dirty = true; // still unconfirmed — the retry must include it
      options.onStatus('error');
      options.onError(error);
      return false;
    } finally {
      saving = false;
    }
  }

  function buildPayload(): Record<string, string> {
    const allowed = options.validIds();
    const answers = options.getAnswers() ?? {};
    const payload: Record<string, string> = {};
    for (const id of allowed) {
      const trimmed = String(answers[id] ?? '').trim();
      payload[id] = trimmed.slice(0, 5000);
    }
    return payload;
  }

  return {
    /** The student changed an answer (answers were already updated). */
    edit(): void {
      if (options.isSubmitted()) return;
      dirty = true;
      options.onStatus('dirty');
      schedule();
    },

    /** Immediate save (navigation, background); no-op when clean. */
    flush(): Promise<boolean> {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      return run();
    },

    /**
     * Hand-in: flush the last typed answer, try one final save (failure is
     * tolerated — the hand-in itself carries everything), then return the
     * full payload for POST /attempt/submit.
     */
    async submitPayload(): Promise<Record<string, string>> {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      await run();
      return buildPayload();
    },

    dispose(): void {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

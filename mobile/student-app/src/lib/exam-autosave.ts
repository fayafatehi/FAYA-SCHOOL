/**
 * Pure autosave controller for the exam take screen (M3, retries added N1c).
 *
 * Rules (unit-tested with fake timers, no react/react-native imports):
 * - an edit marks the attempt dirty and schedules one debounced save;
 * - a save consumes the dirty flag BEFORE it starts, so a successful save
 *   with no new edits is never followed by another save (the old screen
 *   re-saved about every second because the flag was never cleared);
 * - edits landing while a save is in flight chain exactly one more save;
 * - a failed save restores the dirty flag (answers stay unconfirmed) and is
 *   retried by itself after a few seconds, with longer pauses up to 30 s,
 *   until it succeeds, the time runs out, the attempt is handed in or the
 *   screen closes (N1c) — the app coming back to the front retried it at
 *   once through flush();
 * - once the attempt is handed in, no save may start;
 * - a save carries only the answers the server has not confirmed, so it never
 *   touches a question that was answered on the website meanwhile (P1);
 * - submitPayload() flushes the pending edit first and returns every answer
 *   this phone knows (erased ones included) for the hand-in.
 */
import { unsavedDraftAnswers } from './exam-draft';
import { buildSavePayload } from './exam-utils';

export type AutosaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/** Retry pauses after a failed save: a few seconds, growing up to 30 s. */
export const SAVE_RETRY_PAUSES_MS = [5_000, 10_000, 20_000] as const;
export const SAVE_RETRY_MAX_PAUSE_MS = 30_000;

export function saveRetryPauseMs(failedAttempts: number): number {
  if (failedAttempts <= 0) return SAVE_RETRY_PAUSES_MS[0];
  const idx = Math.min(failedAttempts - 1, SAVE_RETRY_PAUSES_MS.length - 1);
  return Math.min(SAVE_RETRY_PAUSES_MS[idx] ?? SAVE_RETRY_MAX_PAUSE_MS, SAVE_RETRY_MAX_PAUSE_MS);
}

export type ExamAutosaveOptions = {
  debounceMs: number;
  /** Latest answers on the phone (the screen keeps them in a ref). */
  getAnswers: () => Record<string, string>;
  /** What the server is known to hold. */
  getConfirmed: () => Record<string, string>;
  /** Question ids that belong to this attempt. */
  validIds: () => string[];
  /** True once the hand-in has been accepted or is being attempted. */
  isSubmitted: () => boolean;
  /** True when the exam time ran out (save retries stop; submit takes over). */
  isTimeOver?: () => boolean;
  /** PATCH /attempt — throws on failure. */
  save: (payload: Record<string, string>) => Promise<void>;
  onStatus: (status: AutosaveStatus) => void;
  /** Save failure surfaced to the screen (EXAM_TIME_EXPIRED, network …). */
  onError: (error: unknown) => void;
};

export function createExamAutosave(options: ExamAutosaveOptions) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  let saving = false;
  let failedAttempts = 0;
  let disposed = false;

  function schedule(): void {
    if (disposed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void run();
    }, options.debounceMs);
  }

  function scheduleRetry(): void {
    if (disposed) return;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void run();
    }, saveRetryPauseMs(failedAttempts));
  }

  function stopTimers(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
  }

  function shouldStop(): boolean {
    return options.isSubmitted() || (options.isTimeOver?.() ?? false);
  }

  async function run(): Promise<boolean> {
    if (disposed || shouldStop()) return true;
    if (!dirty || saving) return false;
    dirty = false; // consume the flag now — never re-save without a new edit
    const payload = unsavedDraftAnswers(knownAnswers(), options.getConfirmed());
    if (Object.keys(payload).length === 0) {
      options.onStatus('saved'); // changed and changed back: nothing to send
      return true;
    }
    saving = true;
    options.onStatus('saving');
    try {
      await options.save(payload);
      failedAttempts = 0;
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
      failedAttempts += 1;
      options.onStatus('error');
      options.onError(error);
      // Try again by itself until it arrives, the time runs out, the attempt
      // is handed in or the screen closes (N1c).
      if (!disposed && !shouldStop()) scheduleRetry();
      return false;
    } finally {
      saving = false;
    }
  }

  function knownAnswers(): Record<string, string> {
    return buildSavePayload(options.getAnswers(), options.validIds());
  }

  return {
    /** The student changed an answer (answers were already updated). */
    edit(): void {
      if (disposed || options.isSubmitted()) return;
      failedAttempts = 0; // a fresh edit restarts the normal debounce path
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      dirty = true;
      options.onStatus('dirty');
      schedule();
    },

    /** Immediate save (navigation, app to the front); no-op when clean. */
    flush(): Promise<boolean> {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      return run();
    },

    /**
     * Hand-in: flush the last typed answer, try one final save (failure is
     * tolerated), then return every answer this phone knows for
     * POST /attempt/submit.
     */
    async submitPayload(): Promise<Record<string, string>> {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      await run();
      return knownAnswers();
    },

    /** Screen closed: stop every timer and retry (N1c stop condition). */
    dispose(): void {
      disposed = true;
      stopTimers();
    },
  };
}

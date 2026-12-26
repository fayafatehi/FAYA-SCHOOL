/**
 * Local draft of unconfirmed exam answers (M3): answers the server has not
 * confirmed yet are kept on the phone under the attempt's id and put back
 * after a restart. The draft is deleted after the hand-in and at sign-out.
 *
 * Pure module: the storage adapter is injected so ts-jest can test it with a
 * fake (the screen wires AsyncStorage in — react-native never loads here).
 */

export type DraftStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

export function draftKeyFor(attemptId: string): string {
  return `faya.exam.draft.${attemptId}`;
}

export async function saveDraft(
  store: DraftStore,
  attemptId: string,
  answers: Record<string, string>,
): Promise<void> {
  try {
    await store.set(draftKeyFor(attemptId), JSON.stringify({ answers }));
  } catch {
    // A full disk must never break the exam — the server autosave still runs.
  }
}

export async function loadDraft(
  store: DraftStore,
  attemptId: string,
): Promise<Record<string, string> | null> {
  try {
    const raw = await store.get(draftKeyFor(attemptId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { answers?: unknown };
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.answers ||
      typeof parsed.answers !== 'object'
    ) {
      return null;
    }
    const answers: Record<string, string> = {};
    for (const [id, value] of Object.entries(parsed.answers as Record<string, unknown>)) {
      if (typeof value === 'string') answers[id] = value;
    }
    return answers;
  } catch {
    return null;
  }
}

export async function clearDraft(store: DraftStore, attemptId: string): Promise<void> {
  try {
    await store.remove(draftKeyFor(attemptId));
  } catch {
    // Nothing sensible to do — the key is gone or storage is unavailable.
  }
}

/**
 * The newest on-phone input wins over the server copy (it may be newer than
 * any confirmed save — that is exactly what the draft protects).
 */
export function mergeDraft(
  serverAnswers: Record<string, string> | null | undefined,
  draft: Record<string, string> | null,
): Record<string, string> {
  if (!draft) return { ...(serverAnswers ?? {}) };
  return { ...(serverAnswers ?? {}), ...draft };
}

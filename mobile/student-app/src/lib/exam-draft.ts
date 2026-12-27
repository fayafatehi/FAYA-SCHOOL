/**
 * On-phone copy of unconfirmed exam answers (M3, reworked in N1).
 *
 * Contract (mirrors the website's src/lib/exam-local-copy.ts):
 * - The copy is filed under the SERVER's attemptId (the primary key of the
 *   IN_PROGRESS attempt row). Without an attemptId no copy is kept at all.
 * - It holds ONLY answers the server has not confirmed — the caller passes
 *   the confirmed map and unsavedDraftAnswers() keeps just the difference.
 *   An erased-but-unconfirmed answer stays in the copy as an empty text.
 *   A confirmed answer is taken out as soon as its save succeeds; if it was
 *   changed again meanwhile it stays (the server copy is older than the edit).
 * - Because the copy only ever holds unconfirmed values, mergeDraft() letting
 *   the copy win is safe: the server cannot hold a newer confirmed value for
 *   a key the copy holds (that value would still be in the confirmed map).
 * - Sharing: the key carries no student id, so sign-out and a sign-in by a
 *   different person wipe EVERY exam copy on the phone (clearAllExamDrafts,
 *   also of students who never cleared theirs). A copy whose person only lost
 *   their session (no sign-out) survives so they can sign in again and go on;
 *   the owner marker (draftOwner*) decides whose copies they are.
 * - Old-format keys of previous app versions (`faya.exam.draft.<examId>:<n>`)
 *   are deleted when an attempt is adopted (clearLegacyExamDrafts).
 *
 * Pure module: the storage adapter is injected so ts-jest can test it with a
 * fake (the screen wires AsyncStorage in — react-native never loads here).
 */

import { normalizeAnswer } from './exam-utils';

export type DraftStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  /** Storage-wide key listing (AsyncStorage.getAllKeys) — cleanup needs it. */
  keys?(): Promise<string[]>;
};

/** Prefix of every exam-copy key, old and new forms. */
const DRAFT_PREFIX = 'faya.exam.draft.';
/** Prefix of the current form: keyed by the server attemptId. */
const DRAFT_V2_PREFIX = 'faya.exam.draft.2.';
/** Marker key holding the user id the stored copies belong to. */
const OWNER_KEY = 'faya.exam.draft.2.owner';

/**
 * v2 copy key: the server attemptId. The previous app version keyed copies
 * under `<examId>:<attemptNo>` (no attemptId, no student) — that shape is
 * legacy now and gets wiped by clearLegacyExamDrafts().
 */
export function draftKeyFor(attemptId: string): string {
  return `${DRAFT_V2_PREFIX}${attemptId}`;
}

/**
 * The answers of `current` the server has NOT confirmed: entries whose value
 * differs from the confirmed map (missing confirmed value counts as '').
 * An erased-but-unconfirmed answer stays here as an empty string. Both sides
 * are compared in the form that is sent (P1).
 */
export function unsavedDraftAnswers(
  current: Record<string, string>,
  confirmed: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, value] of Object.entries(current ?? {})) {
    if (normalizeAnswer(confirmed?.[id]) !== normalizeAnswer(value)) out[id] = value;
  }
  return out;
}

export async function saveDraft(
  store: DraftStore,
  attemptId: string,
  answers: Record<string, string>,
): Promise<void> {
  if (!attemptId) return; // no server attemptId — keep no copy (N1b)
  try {
    if (Object.keys(answers).length === 0) await store.remove(draftKeyFor(attemptId));
    else await store.set(draftKeyFor(attemptId), JSON.stringify({ answers }));
  } catch {
    // A full disk must never break the exam — the server autosave still runs.
  }
}

export async function loadDraft(
  store: DraftStore,
  attemptId: string,
): Promise<Record<string, string> | null> {
  if (!attemptId) return null;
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
  if (!attemptId) return;
  try {
    await store.remove(draftKeyFor(attemptId));
  } catch {
    // Nothing sensible to do — the key is gone or storage is unavailable.
  }
}

async function removePrefixed(store: DraftStore, keepV2: boolean): Promise<void> {
  if (!store.keys) return; // adapter cannot list keys — best effort, nothing to do
  let keys: string[] = [];
  try {
    keys = await store.keys();
  } catch {
    return;
  }
  const doomed = keys.filter(
    (key) => key.startsWith(DRAFT_PREFIX) && (keepV2 ? !key.startsWith(DRAFT_V2_PREFIX) : true),
  );
  if (doomed.length === 0) return;
  try {
    await Promise.all(doomed.map((key) => store.remove(key)));
  } catch {
    // best effort — the next sign-out/sign-in tries again
  }
}

/**
 * Delete EVERY exam copy on the phone — old-format keys included — whichever
 * screen is open. Called at sign-out and when a different person signs in.
 */
export async function clearAllExamDrafts(store: DraftStore): Promise<void> {
  await removePrefixed(store, false);
}

/**
 * Delete only the copies the OLD app version left (keys under
 * `faya.exam.draft.<examId>:<n>`), keeping the current attemptId-keyed ones.
 */
export async function clearLegacyExamDrafts(store: DraftStore): Promise<void> {
  await removePrefixed(store, true);
}

/**
 * Remember whose answers are stored on this phone. Read by the sign-in path:
 * the same person signing in again keeps their copies (session may have
 * ended), a different person wipes them.
 */
export async function setExamDraftOwner(store: DraftStore, userId: string): Promise<void> {
  if (!userId) return;
  try {
    await store.set(OWNER_KEY, userId);
  } catch {
    // best effort
  }
}

export async function getExamDraftOwner(store: DraftStore): Promise<string | null> {
  try {
    const raw = await store.get(OWNER_KEY);
    return typeof raw === 'string' && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

/**
 * The newest on-phone input wins over the server copy for the keys the copy
 * holds. Safe since N1: the copy only holds answers the server has not
 * confirmed, so it cannot bury a newer server-side confirmed value.
 */
export function mergeDraft(
  serverAnswers: Record<string, string> | null | undefined,
  draft: Record<string, string> | null,
): Record<string, string> {
  if (!draft) return { ...(serverAnswers ?? {}) };
  return { ...(serverAnswers ?? {}), ...draft };
}

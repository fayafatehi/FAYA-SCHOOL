/**
 * M3: unconfirmed answers survive a restart (per-attempt local draft).
 * N1 rework: copies are keyed by the SERVER attemptId (v2 prefix), hold only
 * unconfirmed answers, and the whole phone can be wiped between students.
 *
 * The key-format and copy-only-unconfirmed tests fail on the old code, which
 * keyed copies under "<examId>:<attemptNo>" and stored EVERY answer.
 */
import {
  clearAllExamDrafts,
  clearDraft,
  clearLegacyExamDrafts,
  draftKeyFor,
  getExamDraftOwner,
  loadDraft,
  mergeDraft,
  saveDraft,
  setExamDraftOwner,
  unsavedDraftAnswers,
  type DraftStore,
} from '@/lib/exam-draft';

function fakeStore(): DraftStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => {
      map.set(key, value);
    },
    remove: async (key) => {
      map.delete(key);
    },
    keys: async () => Array.from(map.keys()),
  };
}

describe('exam draft store', () => {
  it('keys drafts under the v2 attempt id namespace', () => {
    expect(draftKeyFor('attempt-1')).toBe('faya.exam.draft.2.attempt-1');
    expect(draftKeyFor('attempt-2')).not.toBe(draftKeyFor('attempt-1'));
  });

  it('round-trips answers and isolates attempts', async () => {
    const store = fakeStore();
    await saveDraft(store, 'attempt-1', { q1: 'kept on the phone' });
    await saveDraft(store, 'attempt-2', { q1: 'other attempt' });
    expect(await loadDraft(store, 'attempt-1')).toEqual({ q1: 'kept on the phone' });
    expect(await loadDraft(store, 'attempt-2')).toEqual({ q1: 'other attempt' });
    await clearDraft(store, 'attempt-1');
    expect(await loadDraft(store, 'attempt-1')).toBeNull();
    expect(await loadDraft(store, 'attempt-2')).toEqual({ q1: 'other attempt' });
  });

  it('keeps no copy without a server attemptId (N1b)', async () => {
    const store = fakeStore();
    await saveDraft(store, '', { q1: 'orphan' });
    expect(await loadDraft(store, '')).toBeNull();
    expect(store.map.size).toBe(0);
    await clearDraft(store, '');
    expect(store.map.size).toBe(0);
  });

  it('drops the key again when the copy becomes empty', async () => {
    const store = fakeStore();
    await saveDraft(store, 'a1', { q1: 'unsaved' });
    expect(await loadDraft(store, 'a1')).toEqual({ q1: 'unsaved' });
    await saveDraft(store, 'a1', {});
    expect(await loadDraft(store, 'a1')).toBeNull();
    expect(store.map.size).toBe(0);
  });

  it('survives a restart-shaped store (fresh map, same storage)', async () => {
    const storage = new Map<string, string>();
    const makeStore = (): DraftStore => ({
      get: async (key) => storage.get(key) ?? null,
      set: async (key, value) => {
        storage.set(key, value);
      },
      remove: async (key) => {
        storage.delete(key);
      },
    });
    await saveDraft(makeStore(), 'a1', { q1: 'typed before the crash' });
    expect(await loadDraft(makeStore(), 'a1')).toEqual({ q1: 'typed before the crash' });
  });

  it('ignores corrupt drafts', async () => {
    const store = fakeStore();
    store.map.set(draftKeyFor('a1'), 'not-json{');
    expect(await loadDraft(store, 'a1')).toBeNull();
    store.map.set(draftKeyFor('a2'), JSON.stringify({ nope: true }));
    expect(await loadDraft(store, 'a2')).toBeNull();
  });
});

describe('unsavedDraftAnswers (N1a)', () => {
  it('keeps only answers the server has not confirmed', () => {
    expect(
      unsavedDraftAnswers({ q1: 'A', q2: 'B', q3: 'C' }, { q1: 'A', q2: 'old' }),
    ).toEqual({ q2: 'B', q3: 'C' });
  });

  it('keeps an erased-but-unconfirmed answer as an empty text', () => {
    expect(unsavedDraftAnswers({ q1: '' }, { q1: 'A' })).toEqual({ q1: '' });
  });

  it('compares in the form that is sent: a space at the end is not a change (P1)', () => {
    expect(unsavedDraftAnswers({ q1: 'Aden is ' }, { q1: 'Aden is' })).toEqual({});
  });

  it('drops an erased answer the server already confirmed as empty', () => {
    expect(unsavedDraftAnswers({ q1: '' }, { q1: '' })).toEqual({});
  });

  it('keeps a changed answer after the server confirmed the older value', () => {
    // Save of 'B' succeeded while the student had already typed 'C'.
    expect(unsavedDraftAnswers({ q1: 'C' }, { q1: 'B' })).toEqual({ q1: 'C' });
  });
});

describe('shared-phone cleanup (N1b)', () => {
  it('clearAllExamDrafts removes every copy: v2, legacy and owner marker', async () => {
    const store = fakeStore();
    await saveDraft(store, 'a1', { q1: 'one' });
    store.map.set('faya.exam.draft.exam-9:1', JSON.stringify({ answers: { q1: 'old app' } }));
    await setExamDraftOwner(store, 'student-1');
    expect(store.map.size).toBe(3);
    await clearAllExamDrafts(store);
    expect(store.map.size).toBe(0);
    expect(await getExamDraftOwner(store)).toBeNull();
  });

  it('clearLegacyExamDrafts removes old-app keys but keeps attemptId copies', async () => {
    const store = fakeStore();
    await saveDraft(store, 'a1', { q1: 'current form' });
    store.map.set('faya.exam.draft.exam-9:1', JSON.stringify({ answers: { q1: 'old app' } }));
    await clearLegacyExamDrafts(store);
    expect(await loadDraft(store, 'a1')).toEqual({ q1: 'current form' });
    expect(store.map.has('faya.exam.draft.exam-9:1')).toBe(false);
  });

  it('tracks the owner so the same student keeps their copy on re-sign-in', async () => {
    const store = fakeStore();
    await setExamDraftOwner(store, 'student-1');
    expect(await getExamDraftOwner(store)).toBe('student-1');
    await setExamDraftOwner(store, 'student-2');
    expect(await getExamDraftOwner(store)).toBe('student-2');
  });
});

describe('mergeDraft', () => {
  it('lets the newest on-phone input win over the server copy', () => {
    const merged = mergeDraft({ q1: 'server copy', q2: 'server only' }, { q1: 'newer local' });
    expect(merged).toEqual({ q1: 'newer local', q2: 'server only' });
  });

  it('keeps an erased answer erased', () => {
    expect(mergeDraft({ q1: 'server copy' }, { q1: '' })).toEqual({ q1: '' });
  });

  it('returns the server copy when no draft exists', () => {
    expect(mergeDraft({ q1: 'server' }, null)).toEqual({ q1: 'server' });
  });
});

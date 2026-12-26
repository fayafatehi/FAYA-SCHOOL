/**
 * M3: unconfirmed answers survive a restart (per-attempt local draft).
 *
 * Fails on the old code: nothing stored answers on the phone, so a restart
 * mid-exam threw away everything the server had not confirmed yet.
 */
import {
  clearDraft,
  draftKeyFor,
  loadDraft,
  mergeDraft,
  saveDraft,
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
  };
}

describe('exam draft store', () => {
  it('keys drafts under the attempt id', () => {
    expect(draftKeyFor('attempt-1')).toBe('faya.exam.draft.attempt-1');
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

  it('survives a restart-shaped store (fresh map, same storage)', async () => {
    const storage = new Map<string, string>();
    const storeA: DraftStore = {
      get: async (key) => storage.get(key) ?? null,
      set: async (key, value) => {
        storage.set(key, value);
      },
      remove: async (key) => {
        storage.delete(key);
      },
    };
    await saveDraft(storeA, 'a1', { q1: 'typed before the crash' });
    const storeB: DraftStore = {
      get: async (key) => storage.get(key) ?? null,
      set: async (key, value) => {
        storage.set(key, value);
      },
      remove: async (key) => {
        storage.delete(key);
      },
    };
    expect(await loadDraft(storeB, 'a1')).toEqual({ q1: 'typed before the crash' });
  });

  it('ignores corrupt drafts', async () => {
    const store = fakeStore();
    store.map.set(draftKeyFor('a1'), 'not-json{');
    expect(await loadDraft(store, 'a1')).toBeNull();
    store.map.set(draftKeyFor('a2'), JSON.stringify({ nope: true }));
    expect(await loadDraft(store, 'a2')).toBeNull();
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

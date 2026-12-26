/**
 * The AsyncStorage-backed DraftStore the exam screens and the auth flow both
 * use, so the sign-out/sign-in cleanup (clearAllExamDrafts) touches the very
 * keys the exam screen writes. Split out of take.tsx (N1): the exam screen is
 * not always open when a copy must be deleted.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { DraftStore } from './exam-draft';

export const deviceExamDraftStore: DraftStore = {
  get: (key) => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
  remove: (key) => AsyncStorage.removeItem(key),
  keys: async () => {
    const all = await AsyncStorage.getAllKeys();
    return Array.from(all);
  },
};

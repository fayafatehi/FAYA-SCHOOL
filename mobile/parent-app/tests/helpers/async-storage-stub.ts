/**
 * In-memory AsyncStorage stand-in (the app's real storage never loads here).
 * Imported ONLY through jest.mock('@react-native-async-storage/async-storage').
 */
const map = new Map<string, string>();

export const __store = map;

export function __reset(): void {
  map.clear();
}

const AsyncStorage = {
  async getItem(key: string): Promise<string | null> {
    return map.has(key) ? (map.get(key) as string) : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    map.set(key, String(value));
  },
  async removeItem(key: string): Promise<void> {
    map.delete(key);
  },
  async getAllKeys(): Promise<readonly string[]> {
    return Array.from(map.keys());
  },
  async multiRemove(keys: readonly string[]): Promise<void> {
    for (const key of keys) map.delete(key);
  },
  async clear(): Promise<void> {
    map.clear();
  },
};

export default AsyncStorage;

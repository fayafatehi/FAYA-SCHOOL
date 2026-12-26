/**
 * In-memory expo-secure-store stand-in (session cookie persistence).
 * Imported ONLY through jest.mock('expo-secure-store').
 */
const map = new Map<string, string>();

export const __store = map;

export function __reset(): void {
  map.clear();
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  map.set(key, value);
}

export async function getItemAsync(key: string): Promise<string | null> {
  return map.has(key) ? (map.get(key) as string) : null;
}

export async function deleteItemAsync(key: string): Promise<void> {
  map.delete(key);
}

export default {
  setItemAsync,
  getItemAsync,
  deleteItemAsync,
};

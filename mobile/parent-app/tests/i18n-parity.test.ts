/**
 * Locale dictionary parity: ar.ts must mirror en.ts exactly (recursive deep
 * key comparison) — TypeScript enforces it at compile time via
 * `Record<TranslationKey, string>`; this test enforces it at runtime too.
 */
import { en } from '@/i18n/en';
import { ar } from '@/i18n/ar';

function flattenKeys(value: unknown, prefix = ''): string[] {
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    return keys.flatMap((key) => flattenKeys(record[key], prefix ? `${prefix}.${key}` : key));
  }
  return prefix ? [prefix] : [];
}

function leafValues(value: unknown): unknown[] {
  if (value !== null && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).flatMap(leafValues);
  }
  return [value];
}

describe('locale dictionary parity', () => {
  it('ar.ts has exactly the same key structure as en.ts', () => {
    const enKeys = flattenKeys(en).sort();
    const arKeys = flattenKeys(ar).sort();
    expect(arKeys).toEqual(enKeys);
    expect(new Set(arKeys).size).toBe(arKeys.length); // no duplicate keys
  });

  it('every en value is a non-empty string', () => {
    for (const value of leafValues(en)) {
      expect(typeof value).toBe('string');
      expect((value as string).length).toBeGreaterThan(0);
    }
  });

  it('every ar value is a non-empty string', () => {
    for (const value of leafValues(ar)) {
      expect(typeof value).toBe('string');
      expect((value as string).length).toBeGreaterThan(0);
    }
  });

  it('the dictionaries carry the batch-1 navigation and auth labels', () => {
    const expectedKeys = [
      'app.name',
      'tabs.overview',
      'tabs.notifications',
      'tabs.messages',
      'tabs.settings',
      'login.title',
      'mfa.title',
      'settings.logout',
      'notParent.title',
      'overview.balance',
      'notifications.markAllRead',
      'messages.from',
    ];
    const enKeys = new Set(flattenKeys(en));
    for (const key of expectedKeys) {
      expect(enKeys.has(key)).toBe(true);
    }
  });
});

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

  it('arabic strings are actually Arabic where the UI is user-facing copy', () => {
    // Guards against English filler slipping into ar.ts (brand names /
    // placeholders intentionally excluded).
    const brandAllowlist = /^(FAYA|English|student@example\.com|——————)/;
    for (const value of leafValues(ar) as string[]) {
      if (brandAllowlist.test(value)) continue;
      if (/^[A-Za-z0-9\s.,%/{}·—-]+$/.test(value)) {
        // Pure-ASCII values are only acceptable for placeholders/patterns.
        expect(value).toMatch(/^(student@example\.com|English|——————|\{count\}\/\{max\})$/);
      }
    }
    expect(ar['overview.graded']).toMatch(/[\u0600-\u06FF]/);
    expect(ar['quickActions.absences']).toMatch(/[\u0600-\u06FF]/);
    expect(ar['notStudent.body']).toMatch(/[\u0600-\u06FF]/);
  });

  it('the dictionaries carry the student navigation and auth labels', () => {
    const expectedKeys = [
      'app.name',
      'tabs.overview',
      'tabs.notifications',
      'tabs.messages',
      'tabs.settings',
      'login.title',
      'mfa.title',
      'settings.logout',
      'notStudent.title',
      'overview.attendance',
      'overview.maxScore',
      'quickActions.absences',
      'settings.studentNo',
      'settings.class',
      'notifications.markAllRead',
      'messages.from',
    ];
    const enKeys = new Set(flattenKeys(en));
    for (const key of expectedKeys) {
      expect(enKeys.has(key)).toBe(true);
    }
  });
});

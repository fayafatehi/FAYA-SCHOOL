/**
 * i18n context: typed dictionary access + persistent locale (AsyncStorage).
 * Default locale is `ar` (Arabic-first school), switchable in Settings.
 * I18nManager.allowRTL(true) is applied at module load; forceRTL follows the
 * locale and takes full effect after the next app restart (standard RN
 * limitation — screens additionally use rowDir/textDir helpers meanwhile).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { I18nManager } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { en, type TranslationKey } from './en';
import { ar } from './ar';
import type { Locale } from '@/lib/types';

export const LOCALE_STORAGE_KEY = 'faya.locale';
export const DEFAULT_LOCALE: Locale = 'ar';

export function applyRtlPreferences(locale: Locale): void {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(locale === 'ar');
}

const DICTIONARIES: Record<Locale, Record<TranslationKey, string>> = { en, ar };

export type TranslationVars = Record<string, string | number>;

export type I18nContextValue = {
  locale: Locale;
  isRTL: boolean;
  t: (key: TranslationKey, vars?: TranslationVars) => string;
  setLocale: (locale: Locale) => void;
};

const I18nContext = createContext<I18nContextValue | null>(null);

function interpolate(template: string, vars?: TranslationVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);

  // Load the persisted locale once on mount, then apply RTL preferences.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(LOCALE_STORAGE_KEY);
        if (!cancelled && (stored === 'en' || stored === 'ar')) {
          setLocaleState(stored);
          applyRtlPreferences(stored);
        }
      } catch {
        // keep default locale when storage is unavailable
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: TranslationVars): string => {
      const dict = DICTIONARIES[locale] ?? DICTIONARIES.en;
      const value = dict[key] ?? en[key] ?? key;
      return interpolate(value, vars);
    },
    [locale],
  );

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    applyRtlPreferences(next);
    void AsyncStorage.setItem(LOCALE_STORAGE_KEY, next).catch(() => {
      // non-fatal: the in-session locale still switches
    });
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({ locale, isRTL: locale === 'ar', t, setLocale }),
    [locale, t, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useT must be used inside <I18nProvider>');
  }
  return ctx;
}

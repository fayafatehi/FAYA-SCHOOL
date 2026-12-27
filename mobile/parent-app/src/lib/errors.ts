/**
 * Maps ApiError codes to localized dictionary keys with safe fallbacks.
 * Pure module (no react-native imports).
 */
import { ApiError } from './api-client';
import type { TranslationKey } from '@/i18n/en';

export type TFn = (key: TranslationKey, vars?: Record<string, string | number>) => string;

/** Generic renderer for data screens (overview/notifications/messages). */
export function apiErrorText(error: unknown, t: TFn): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'TIMEOUT':
        return t('common.error.timeout');
      case 'NETWORK_ERROR':
        return t('common.error.network');
      case 'UNAUTHENTICATED':
      case 'FORBIDDEN':
      case 'INTERNAL':
        return t('common.error.generic');
      default:
        return error.message || t('common.error.unknown');
    }
  }
  return t('common.error.unknown');
}

/** Login screen: map auth-specific codes first, then the generic renderer. */
export function loginErrorText(error: unknown, t: TFn): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'INVALID_CREDENTIALS':
        return t('login.error.invalidCredentials');
      case 'RATE_LIMITED':
        return t('login.error.rateLimited');
      case 'LOCKED':
        return t('login.error.locked');
      case 'DISABLED':
        return t('login.error.disabled');
      default:
        return apiErrorText(error, t);
    }
  }
  return t('common.error.generic');
}

/** MFA screen: MFA_INVALID / MFA_EXPIRED per the locked contract. */
export function mfaErrorText(error: unknown, t: TFn): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'MFA_INVALID':
      case 'INVALID_CREDENTIALS':
        return t('mfa.error.invalidCode');
      case 'MFA_EXPIRED':
      case 'NO_SESSION':
        return t('mfa.error.expired');
      case 'RATE_LIMITED':
        return t('login.error.rateLimited');
      default:
        return apiErrorText(error, t);
    }
  }
  return t('common.error.generic');
}

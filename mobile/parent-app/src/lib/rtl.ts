/**
 * Direction-aware layout helpers.
 *
 * I18nManager.forceRTL only fully applies after an app restart, so layouts use
 * these helpers to stay correct BOTH before and after the restart: when the
 * system direction matches the locale we keep plain rows (the system mirrors
 * them); when they disagree (locale switched but not yet restarted) we flip
 * manually with row-reverse.
 */
import { I18nManager, type TextStyle, type ViewStyle } from 'react-native';

export function rowDir(localeIsRTL: boolean): ViewStyle {
  return { flexDirection: localeIsRTL !== I18nManager.isRTL ? 'row-reverse' : 'row' };
}

export function textDir(localeIsRTL: boolean): TextStyle {
  return {
    textAlign: localeIsRTL ? 'right' : 'left',
    writingDirection: localeIsRTL ? 'rtl' : 'ltr',
  };
}

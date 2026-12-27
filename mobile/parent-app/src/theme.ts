/**
 * FAYA design tokens (brand-locked).
 * teal #0B4F4A primary · saffron #F2AE1C accent · ink #14232B text
 * mist #EEF3F2 background tint · paper #FFFFFF surface · danger #A62B1F
 */
export const theme = {
  colors: {
    primary: '#0B4F4A',
    primarySoft: '#E1EDEA',
    accent: '#F2AE1C',
    accentSoft: '#FCF1DC',
    ink: '#14232B',
    muted: '#5E7370',
    mist: '#EEF3F2',
    paper: '#FFFFFF',
    border: '#D9E3E1',
    danger: '#A62B1F',
    dangerSoft: '#F7E5E2',
    success: '#1E7A55',
    successSoft: '#E3F1EA',
    onPrimary: '#FFFFFF',
    skeleton: '#E2ECEA',
  },
  radius: {
    control: 8,
    card: 12,
    pill: 999,
  },
  controlHeight: 44,
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    xxl: 32,
  },
  shadow: {
    shadowColor: '#14232B',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
} as const;

export type AppTheme = typeof theme;

/**
 * FAYA brand UI primitives (light theme, 44pt control height, radius 8/12).
 * All text-bearing components are direction-aware via the i18n context.
 */
import React, { useCallback, useEffect, useRef, type ComponentProps } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { theme } from '@/theme';
import { rowDir, textDir } from '@/lib/rtl';
import { useT } from '@/i18n';
import type { PillTone } from '@/lib/tone';

export type FeatherName = ComponentProps<typeof Feather>['name'];

// Canonical tone union lives in a react-native-free module (pure helpers use it).
export type { PillTone } from '@/lib/tone';

// ------------------------------------------------------------------ Screen

export function Screen({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <SafeAreaView style={[styles.screen, style]} edges={['top']}>
      {children}
    </SafeAreaView>
  );
}

export function ScreenHeader({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  const { isRTL } = useT();
  return (
    <View style={[styles.header, rowDir(isRTL)]}>
      <View style={styles.headerText}>
        <View style={[rowDir(isRTL), styles.brandRow]}>
          <Text style={styles.brand}>FAYA</Text>
          <View style={styles.brandDot} />
        </View>
        <Text style={[styles.headerTitle, textDir(isRTL)]}>{title}</Text>
      </View>
      {action}
    </View>
  );
}

/**
 * Sub-screen header (stack screens outside the tab group): back chevron +
 * title + optional trailing action. Back falls back to the tabs root when
 * there is nothing to pop (deep link).
 */
export function BackHeader({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  const { t, isRTL } = useT();
  const router = useRouter();
  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);
  return (
    <View style={[styles.backHeader, rowDir(isRTL)]}>
      <Pressable
        onPress={goBack}
        accessibilityRole="button"
        accessibilityLabel={t('common.back')}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        style={({ pressed }) => [styles.backButton, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Feather name={isRTL ? 'chevron-right' : 'chevron-left'} size={24} color={theme.colors.primary} />
      </Pressable>
      <Text style={[styles.backTitle, textDir(isRTL)]} numberOfLines={1}>
        {title}
      </Text>
      {action}
    </View>
  );
}

// -------------------------------------------------------------------- Card

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: string }) {
  const { isRTL } = useT();
  return <Text style={[styles.sectionTitle, textDir(isRTL)]}>{children}</Text>;
}

// ------------------------------------------------------------------ Button

type ButtonVariant = 'primary' | 'outline' | 'danger';

export function PrimaryButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  variant = 'primary',
  accessibilityLabel,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: ButtonVariant;
  accessibilityLabel?: string;
}) {
  const inactive = disabled || loading;
  const filled = variant !== 'outline';
  const bgColor =
    variant === 'primary' ? theme.colors.primary : variant === 'danger' ? theme.colors.danger : theme.colors.paper;
  const titleColor =
    variant === 'primary' ? '#FFFFFF' : variant === 'danger' ? theme.colors.danger : theme.colors.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bgColor, opacity: inactive ? 0.55 : pressed ? 0.92 : 1 },
        variant === 'outline' && { borderWidth: 1, borderColor: theme.colors.border },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={filled ? '#FFFFFF' : theme.colors.primary} />
      ) : null}
      <Text style={[styles.buttonTitle, { color: titleColor }, loading && styles.buttonTitleGap]}>
        {title}
      </Text>
    </Pressable>
  );
}

// -------------------------------------------------------------------- Chip

export function Chip({
  label,
  sublabel,
  initials,
  selected,
  onPress,
}: {
  label: string;
  sublabel?: string;
  initials: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { isRTL } = useT();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.chip,
        rowDir(isRTL),
        { opacity: pressed ? 0.85 : 1 },
        selected && styles.chipSelected,
      ]}
    >
      <View style={[styles.chipAvatar, selected && styles.chipAvatarSelected]}>
        <Text style={[styles.chipAvatarText, selected && styles.chipAvatarTextSelected]}>{initials}</Text>
      </View>
      <View style={styles.chipTextCol}>
        <Text
          numberOfLines={1}
          style={[styles.chipLabel, textDir(isRTL), selected && styles.chipLabelSelected]}
        >
          {label}
        </Text>
        {sublabel ? (
          <Text
            numberOfLines={1}
            style={[styles.chipSublabel, textDir(isRTL), selected && styles.chipSublabelSelected]}
          >
            {sublabel}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

// -------------------------------------------------------------------- Pill

const PILL_COLORS: Record<PillTone, { bg: string; fg: string }> = {
  ok: { bg: theme.colors.successSoft, fg: theme.colors.success },
  info: { bg: theme.colors.primarySoft, fg: theme.colors.primary },
  warn: { bg: theme.colors.accentSoft, fg: theme.colors.accent },
  danger: { bg: theme.colors.dangerSoft, fg: theme.colors.danger },
  neutral: { bg: theme.colors.mist, fg: theme.colors.muted },
};

export function Pill({ label, tone = 'neutral' }: { label: string; tone?: PillTone }) {
  const colors = PILL_COLORS[tone];
  return (
    <View style={[styles.pill, { backgroundColor: colors.bg }]}>
      <Text style={[styles.pillText, { color: colors.fg }]}>{label}</Text>
    </View>
  );
}

// -------------------------------------------------------------- ProgressBar

export function ProgressBar({
  ratio,
  color = theme.colors.primary,
}: {
  ratio: number;
  color?: string;
}) {
  const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
  return (
    <View
      style={styles.track}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: pct }}
    >
      <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
    </View>
  );
}

// ------------------------------------------------------------- ErrorBanner

export function ErrorBanner({
  message,
  onClose,
}: {
  message: string;
  onClose?: () => void;
}) {
  const { isRTL } = useT();
  return (
    <View style={[styles.banner, rowDir(isRTL)]}>
      <Feather name="alert-circle" size={18} color={theme.colors.danger} />
      <Text style={[styles.bannerText, textDir(isRTL), styles.flexOne]}>{message}</Text>
      {onClose ? (
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="close"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Feather name="x" size={16} color={theme.colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------- StaleNotice

/** M2: shown when a same-view refresh failed and the previous data stays. */
export function StaleNotice() {
  const { t, isRTL } = useT();
  return (
    <View style={[styles.staleBanner, rowDir(isRTL)]}>
      <Feather name="wifi-off" size={18} color={theme.colors.accent} />
      <Text style={[styles.staleBannerText, textDir(isRTL), styles.flexOne]}>
        {t('common.staleNotice')}
      </Text>
    </View>
  );
}

// ----------------------------------------------------------- SuccessBanner

/** Positive-tone twin of ErrorBanner (accent for confirmations, not errors). */
export function SuccessBanner({
  message,
  onClose,
}: {
  message: string;
  onClose?: () => void;
}) {
  const { isRTL } = useT();
  return (
    <View style={[styles.successBanner, rowDir(isRTL)]}>
      <Feather name="check-circle" size={18} color={theme.colors.success} />
      <Text style={[styles.successBannerText, textDir(isRTL), styles.flexOne]}>{message}</Text>
      {onClose ? (
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="close"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Feather name="x" size={16} color={theme.colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------- ErrorState

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const { t } = useT();
  return (
    <View style={styles.stateBox}>
      <View style={styles.stateIconCircle}>
        <Feather name="wifi-off" size={26} color={theme.colors.muted} />
      </View>
      <Text style={styles.stateTitle}>{message}</Text>
      <View style={styles.stateAction}>
        <PrimaryButton title={t('common.retry')} onPress={onRetry} variant="outline" />
      </View>
    </View>
  );
}

// -------------------------------------------------------------- EmptyState

export function EmptyState({
  icon = 'inbox',
  title,
  hint,
}: {
  icon?: FeatherName;
  title: string;
  hint?: string;
}) {
  const { isRTL } = useT();
  return (
    <View style={styles.stateBox}>
      <View style={styles.stateIconCircle}>
        <Feather name={icon} size={26} color={theme.colors.muted} />
      </View>
      <Text style={[styles.stateTitle, textDir(isRTL)]}>{title}</Text>
      {hint ? <Text style={[styles.stateHint, textDir(isRTL)]}>{hint}</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------- Skeleton

export function Skeleton({
  height = 16,
  width,
  radius = theme.radius.control,
  style,
}: {
  height?: number;
  width?: number | `${number}%`;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const opacity = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.55, duration: 650, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [opacity]);
  return (
    <Animated.View
      style={[{ height, width, borderRadius: radius, backgroundColor: theme.colors.skeleton, opacity }, style]}
    />
  );
}

// ------------------------------------------------------------ Form inputs

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  const { isRTL } = useT();
  return (
    <View>
      <Text style={[styles.fieldLabel, textDir(isRTL)]}>{label}</Text>
      {children}
      {error ? <Text style={[styles.fieldError, textDir(isRTL)]}>{error}</Text> : null}
    </View>
  );
}

export function Input(props: TextInputProps) {
  const { isRTL } = useT();
  return (
    <TextInput
      {...props}
      style={[styles.input, { textAlign: isRTL ? 'right' : 'left' }, props.style]}
      placeholderTextColor={theme.colors.muted}
    />
  );
}

// ------------------------------------------------------------------ Avatar

export function Avatar({ initials, size = 44 }: { initials: string; size?: number }) {
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[styles.avatarText, { fontSize: size * 0.36 }]}>{initials}</Text>
    </View>
  );
}

// ------------------------------------------------------------------ styles

const shadowStyle: ViewStyle = {
  ...theme.shadow,
  shadowColor: theme.shadow.shadowColor,
  shadowOpacity: theme.shadow.shadowOpacity,
  shadowRadius: theme.shadow.shadowRadius,
  shadowOffset: theme.shadow.shadowOffset,
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.mist,
  },
  header: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  brandRow: {
    alignItems: 'center',
    gap: 4,
  },
  brand: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 2,
    color: theme.colors.primary,
  },
  brandDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.accent,
  },
  headerTitle: {
    marginTop: theme.spacing.xs,
    fontSize: 26,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  backHeader: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  backButton: {
    width: theme.controlHeight,
    height: theme.controlHeight,
    borderRadius: theme.radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.paper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  backTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  card: {
    backgroundColor: theme.colors.paper,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    ...shadowStyle,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.ink,
    marginBottom: theme.spacing.sm,
  },
  button: {
    minHeight: theme.controlHeight,
    borderRadius: theme.radius.control,
    paddingHorizontal: theme.spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
  },
  buttonTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  buttonTitleGap: {
    marginLeft: theme.spacing.sm,
  },
  chip: {
    minHeight: theme.controlHeight,
    maxWidth: 180,
    borderRadius: theme.radius.control,
    backgroundColor: theme.colors.paper,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  chipSelected: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  chipAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipAvatarSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  chipAvatarText: {
    fontSize: 12,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  chipAvatarTextSelected: {
    color: '#FFFFFF',
  },
  chipTextCol: {
    flexShrink: 1,
  },
  chipLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  chipLabelSelected: {
    color: '#FFFFFF',
  },
  chipSublabel: {
    fontSize: 11,
    color: theme.colors.muted,
  },
  chipSublabelSelected: {
    color: 'rgba(255, 255, 255, 0.82)',
  },
  pill: {
    alignSelf: 'flex-start',
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm + 2,
    paddingVertical: 3,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  track: {
    height: 8,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.mist,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: theme.radius.pill,
  },
  banner: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.control,
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
    alignItems: 'center',
  },
  bannerText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.danger,
  },
  staleBanner: {
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.control,
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
    alignItems: 'center',
  },
  staleBannerText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.ink,
  },
  successBanner: {
    backgroundColor: theme.colors.successSoft,
    borderRadius: theme.radius.control,
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
    alignItems: 'center',
  },
  successBannerText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.success,
  },
  flexOne: {
    flex: 1,
  },
  stateBox: {
    alignItems: 'center',
    paddingVertical: theme.spacing.xxl,
    paddingHorizontal: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  stateIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.paper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.ink,
    textAlign: 'center',
  },
  stateHint: {
    fontSize: 13,
    color: theme.colors.muted,
    textAlign: 'center',
    lineHeight: 19,
  },
  stateAction: {
    minWidth: 160,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.ink,
    marginBottom: theme.spacing.sm,
  },
  fieldError: {
    marginTop: theme.spacing.xs,
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.danger,
  },
  input: {
    minHeight: theme.controlHeight,
    borderRadius: theme.radius.control,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.paper,
    paddingHorizontal: theme.spacing.md,
    fontSize: 15,
    color: theme.colors.ink,
  },
  avatar: {
    backgroundColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontWeight: '800',
    color: theme.colors.primary,
  },
});

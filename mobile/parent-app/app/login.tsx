/**
 * Login screen: bilingual email/password form with inline validation, a
 * server-error banner (INVALID_CREDENTIALS / RATE_LIMITED / LOCKED / DISABLED),
 * loading state, and a language toggle. On mfaRequired the auth context
 * switches to `pendingMfa` and this screen redirects to /mfa.
 */
import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Redirect } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { ApiError } from '@/lib/api-client';
import { loginErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { ErrorBanner, Field, Input, PrimaryButton, Screen } from '@/components/ui';
import { theme } from '@/theme';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginScreen() {
  const { t, locale, setLocale, isRTL } = useT();
  const { status, signIn } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'booting' || status === 'bootError') return null; // root shows splash
  if (status === 'authed') return <Redirect href="/(tabs)" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notParent') return <Redirect href="/not-parent" />;

  const submit = async () => {
    const errors: { email?: string; password?: string } = {};
    if (!EMAIL_PATTERN.test(email.trim())) errors.email = t('login.validation.email');
    if (password.length === 0) errors.password = t('login.validation.password');
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    setBanner(null);
    try {
      await signIn(email.trim(), password);
    } catch (error) {
      setBanner(loginErrorText(error, t));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[rowDir(isRTL), styles.topRow]}>
            <View style={[rowDir(isRTL), styles.brandRow]}>
              <Text style={styles.brand}>FAYA</Text>
              <View style={styles.brandDot} />
            </View>
            <Pressable
              onPress={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
              accessibilityRole="button"
              accessibilityLabel={t('login.language')}
              style={({ pressed }) => [styles.langToggle, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={styles.langToggleText}>{locale === 'ar' ? 'English' : 'العربية'}</Text>
            </Pressable>
          </View>

          <View style={styles.intro}>
            <Text style={[styles.title, textDir(isRTL)]}>{t('login.title')}</Text>
            <Text style={[styles.subtitle, textDir(isRTL)]}>{t('login.subtitle')}</Text>
          </View>

          {banner ? <ErrorBanner message={banner} onClose={() => setBanner(null)} /> : null}

          <View style={styles.form}>
            <Field label={t('login.email')} error={fieldErrors.email}>
              <Input
                value={email}
                onChangeText={setEmail}
                placeholder={t('login.emailPlaceholder')}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                editable={!submitting}
                returnKeyType="next"
              />
            </Field>
            <Field label={t('login.password')} error={fieldErrors.password}>
              <Input
                value={password}
                onChangeText={setPassword}
                placeholder={t('login.passwordPlaceholder')}
                secureTextEntry
                editable={!submitting}
                returnKeyType="done"
                onSubmitEditing={() => void submit()}
              />
            </Field>
            <PrimaryButton
              title={submitting ? t('login.submitting') : t('login.submit')}
              onPress={() => void submit()}
              loading={submitting}
              disabled={submitting}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
  },
  topRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandRow: {
    alignItems: 'center',
    gap: 6,
  },
  brand: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 4,
    color: theme.colors.primary,
  },
  brandDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: theme.colors.accent,
  },
  langToggle: {
    minHeight: theme.controlHeight,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.control,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.paper,
  },
  langToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  intro: {
    marginTop: theme.spacing.xl,
    gap: theme.spacing.sm,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.muted,
  },
  form: {
    gap: theme.spacing.lg,
    marginTop: theme.spacing.sm,
  },
});

/**
 * MFA screen: 6-digit TOTP verification against POST /auth/mfa using the
 * stored faya_mfa cookie. MFA_INVALID → inline banner + retry; MFA_EXPIRED →
 * banner + easy path back to the login screen.
 */
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { mfaErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { ErrorBanner, Input, PrimaryButton, Screen } from '@/components/ui';
import { theme } from '@/theme';

const CODE_LENGTH = 6;

export default function MfaScreen() {
  const { t, isRTL } = useT();
  const { status, verifyMfa, cancelMfa } = useAuth();

  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  if (status === 'booting' || status === 'bootError') return null;
  if (status === 'authed') return <Redirect href="/(tabs)" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;
  if (status !== 'pendingMfa') return <Redirect href="/login" />;

  const submit = async () => {
    if (code.length !== CODE_LENGTH || submitting) return;
    setSubmitting(true);
    setBanner(null);
    try {
      await verifyMfa(code);
    } catch (error) {
      setBanner(mfaErrorText(error, t));
    } finally {
      setSubmitting(false);
    }
  };

  const backToLogin = () => {
    void cancelMfa();
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.intro}>
          <Text style={[styles.title, textDir(isRTL)]}>{t('mfa.title')}</Text>
          <Text style={[styles.subtitle, textDir(isRTL)]}>{t('mfa.subtitle')}</Text>
        </View>

        {banner ? <ErrorBanner message={banner} onClose={() => setBanner(null)} /> : null}

        <Input
          value={code}
          onChangeText={(value) => setCode(value.replace(/[^0-9]/g, '').slice(0, CODE_LENGTH))}
          placeholder={t('mfa.codePlaceholder')}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          editable={!submitting}
          style={styles.codeInput}
          onSubmitEditing={() => void submit()}
        />

        <PrimaryButton
          title={submitting ? t('mfa.verifying') : t('mfa.submit')}
          onPress={() => void submit()}
          loading={submitting}
          disabled={submitting || code.length !== CODE_LENGTH}
        />

        <Pressable
          onPress={backToLogin}
          accessibilityRole="button"
          accessibilityLabel={t('mfa.backToLogin')}
          style={({ pressed }) => [styles.backButton, { opacity: pressed ? 0.7 : 1 }]}
        >
          <View style={[rowDir(isRTL), styles.backRow]}>
            <Text style={[styles.backText, textDir(isRTL)]}>{t('mfa.backToLogin')}</Text>
          </View>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
  },
  intro: {
    gap: theme.spacing.sm,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.muted,
  },
  codeInput: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 10,
    textAlign: 'center',
  },
  backButton: {
    minHeight: theme.controlHeight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backRow: {
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  backText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.primary,
  },
});

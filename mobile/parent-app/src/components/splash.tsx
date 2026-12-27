/**
 * Bootstrapping splash: shown while the stored session cookie is verified
 * via GET /auth/me. Doubles as the retry surface when the server is
 * unreachable during boot.
 */
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { PrimaryButton, Screen } from './ui';
import { theme } from '@/theme';

export function Splash() {
  const { t, isRTL } = useT();
  const { status, bootstrapError, retryBootstrap } = useAuth();
  const failed = status === 'bootError';

  return (
    <Screen style={styles.center}>
      <View style={styles.brandRow}>
        <Text style={styles.brand}>FAYA</Text>
        <View style={styles.brandDot} />
      </View>
      <Text style={[styles.tagline, { textAlign: isRTL ? 'right' : 'center' }]}>{t('app.tagline')}</Text>
      {failed ? (
        <View style={styles.failedBox}>
          <Text style={styles.failedText}>
            {bootstrapError?.code === 'TIMEOUT' || bootstrapError?.code === 'NETWORK_ERROR'
              ? t('splash.failed')
              : t('common.error.generic')}
          </Text>
          <PrimaryButton title={t('common.retry')} onPress={retryBootstrap} variant="outline" />
        </View>
      ) : (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="small" color={theme.colors.primary} />
          <Text style={styles.loadingText}>{t('splash.checking')}</Text>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.xl,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  brand: {
    fontSize: 44,
    fontWeight: '800',
    letterSpacing: 6,
    color: theme.colors.primary,
  },
  brandDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: theme.colors.accent,
    marginTop: 18,
  },
  tagline: {
    marginTop: theme.spacing.sm,
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  loadingBox: {
    marginTop: theme.spacing.xxl,
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  failedBox: {
    marginTop: theme.spacing.xxl,
    alignItems: 'center',
    gap: theme.spacing.lg,
    alignSelf: 'stretch',
  },
  failedText: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.danger,
    textAlign: 'center',
  },
});

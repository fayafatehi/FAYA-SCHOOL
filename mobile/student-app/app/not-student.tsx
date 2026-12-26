/**
 * Shown when GET /auth/me reports a session whose roles do NOT include
 * STUDENT (staff/parent sessions are never kept inside the student app).
 * Offers a real logout (POST /auth/logout → clear store → login).
 */
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { textDir } from '@/lib/rtl';
import { PrimaryButton, Screen } from '@/components/ui';
import { theme } from '@/theme';

export default function NotStudentScreen() {
  const { t, isRTL } = useT();
  const { status, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  if (status === 'booting' || status === 'bootError') return null;
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'authed') return <Redirect href="/(tabs)" />;

  const runSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <Screen style={styles.center}>
      <View style={styles.iconCircle}>
        <Feather name="shield-off" size={30} color={theme.colors.danger} />
      </View>
      <Text style={[styles.title, textDir(isRTL)]}>{t('notStudent.title')}</Text>
      <Text style={[styles.body, textDir(isRTL)]}>{t('notStudent.body')}</Text>
      <View style={styles.action}>
        <PrimaryButton
          title={signingOut ? t('common.loading') : t('notStudent.logout')}
          onPress={() => void runSignOut()}
          loading={signingOut}
          disabled={signingOut}
          variant="danger"
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.xl,
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: theme.colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    marginTop: theme.spacing.lg,
    fontSize: 22,
    fontWeight: '800',
    color: theme.colors.ink,
    textAlign: 'center',
  },
  body: {
    marginTop: theme.spacing.md,
    fontSize: 14,
    lineHeight: 22,
    color: theme.colors.muted,
    textAlign: 'center',
  },
  action: {
    marginTop: theme.spacing.xl,
    alignSelf: 'stretch',
  },
});

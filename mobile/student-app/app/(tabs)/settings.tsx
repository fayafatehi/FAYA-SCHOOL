/**
 * Settings tab: student profile (from /auth/me + the portal summary: name,
 * student ID, class), language switcher (English/العربية with the standard
 * "restart to fully mirror" note), and a real logout with confirmation
 * (POST /auth/logout → clear SecureStore → login).
 */
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { Feather } from '@expo/vector-icons';
import { Redirect } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { useSummaryContext } from '@/lib/app-providers';
import { rowDir, textDir } from '@/lib/rtl';
import { initialsOf, localizedText } from '@/lib/summary-utils';
import { Avatar, Card, PrimaryButton, Screen, ScreenHeader, SectionTitle } from '@/components/ui';
import { theme } from '@/theme';
import type { TranslationKey } from '@/i18n/en';

const KNOWN_ROLE_KEYS: Record<string, TranslationKey> = {
  STUDENT: 'settings.role.STUDENT',
};

export default function SettingsScreen() {
  const { t, locale, setLocale, isRTL } = useT();
  const { profile, signOut } = useAuth();
  const summary = useSummaryContext();
  const [signingOut, setSigningOut] = useState(false);

  // M4/N2: end the session on every screen — a dead session goes back to
  // sign-in instead of staying open with errors. The guards sit below the
  // last hook of the screen, never above one.
  const { status } = useAuth();
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;

  const user = profile?.user ?? null;
  const roles = profile?.roles ?? [];
  const student = summary.data?.student ?? null;
  const classRoom = summary.data?.classRoom ?? null;

  const roleLabel = (role: string): string => {
    const key = KNOWN_ROLE_KEYS[role];
    return key ? t(key) : role;
  };

  const confirmSignOut = () => {
    Alert.alert(t('settings.logoutTitle'), t('settings.logoutBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('settings.logout'),
        style: 'destructive',
        onPress: () => {
          setSigningOut(true);
          void signOut().finally(() => setSigningOut(false));
        },
      },
    ]);
  };

  return (
    <Screen>
      <ScreenHeader title={t('settings.title')} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card>
          <SectionTitle>{t('settings.profile')}</SectionTitle>
          <View style={[rowDir(isRTL), styles.profileRow]}>
            <Avatar initials={initialsOf(user?.name ?? user?.email ?? '')} size={52} />
            <View style={styles.profileBody}>
              <Text style={[styles.profileName, textDir(isRTL)]}>
                {locale === 'ar'
                  ? user?.nameAr || user?.name || '—'
                  : user?.name || user?.email || '—'}
              </Text>
              {user?.email ? (
                <Text style={[styles.profileEmail, textDir(isRTL)]}>{user.email}</Text>
              ) : null}
              {roles.length > 0 ? (
                <View style={[rowDir(isRTL), styles.rolesRow]}>
                  {roles.map((role) => (
                    <View key={role} style={styles.rolePill}>
                      <Text style={styles.rolePillText}>{roleLabel(role)}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
          {student ? (
            <View style={styles.detailsStack}>
              <View style={[rowDir(isRTL), styles.detailRow]}>
                <Text style={[styles.detailLabel, textDir(isRTL)]}>{t('settings.studentNo')}</Text>
                <Text style={styles.detailValue}>{student.studentNo}</Text>
              </View>
              {classRoom && classRoom.name ? (
                <View style={[rowDir(isRTL), styles.detailRow]}>
                  <Text style={[styles.detailLabel, textDir(isRTL)]}>{t('settings.class')}</Text>
                  <Text style={[styles.detailValue, textDir(isRTL)]}>
                    {localizedText(classRoom.name, classRoom.nameAr, locale)}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </Card>

        <Card>
          <SectionTitle>{t('settings.language')}</SectionTitle>
          <LanguageOption
            label={t('settings.language.english')}
            selected={locale === 'en'}
            onPress={() => setLocale('en')}
          />
          <LanguageOption
            label={t('settings.language.arabic')}
            selected={locale === 'ar'}
            onPress={() => setLocale('ar')}
          />
          <View style={[rowDir(isRTL), styles.noteRow]}>
            <Feather name="info" size={14} color={theme.colors.muted} />
            <Text style={[styles.noteText, textDir(isRTL)]}>{t('settings.restartNote')}</Text>
          </View>
        </Card>

        <Card>
          <SectionTitle>{t('settings.version')}</SectionTitle>
          <Text style={styles.versionText}>
            {`${t('app.name')} · ${Constants.expoConfig?.version ?? '1.0.0'}`}
          </Text>
        </Card>

        <PrimaryButton
          title={t('settings.logout')}
          onPress={confirmSignOut}
          loading={signingOut}
          disabled={signingOut}
          variant="danger"
        />
      </ScrollView>
    </Screen>
  );
}

function LanguageOption({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { isRTL } = useT();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.languageRow, rowDir(isRTL), { opacity: pressed ? 0.75 : 1 }]}
    >
      <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
        {selected ? <View style={styles.radioInner} /> : null}
      </View>
      <Text style={[styles.languageLabel, textDir(isRTL), selected && styles.languageLabelSelected]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
  },
  profileRow: {
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  profileBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  profileName: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  profileEmail: {
    fontSize: 13,
    color: theme.colors.muted,
  },
  rolesRow: {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
    flexWrap: 'wrap',
  },
  rolePill: {
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm + 2,
    paddingVertical: 3,
  },
  rolePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  detailsStack: {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.border,
  },
  detailRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
  },
  detailLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  languageRow: {
    minHeight: theme.controlHeight,
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterSelected: {
    borderColor: theme.colors.primary,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.primary,
  },
  languageLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: theme.colors.ink,
  },
  languageLabelSelected: {
    fontWeight: '800',
    color: theme.colors.primary,
  },
  noteRow: {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.md,
    alignItems: 'flex-start',
  },
  noteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    color: theme.colors.muted,
  },
  versionText: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.muted,
  },
});

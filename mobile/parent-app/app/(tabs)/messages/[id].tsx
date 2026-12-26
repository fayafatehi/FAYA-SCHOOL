/**
 * Message detail (inside the Messages tab): full sender-or-recipient, date,
 * subject and body view. Unread inbox messages are marked as read on open via
 * PATCH /messages/[id] { action: "read" }, and the shared summary is
 * refreshed so the tab badge stays honest.
 */
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useT } from '@/i18n';
import { useMessagesContext, useSummaryContext } from '@/lib/app-providers';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDateTime, initialsOf } from '@/lib/summary-utils';
import { Avatar, Card, EmptyState, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth-context';
import { theme } from '@/theme';

export default function MessageDetailScreen() {
  const { t, locale, isRTL } = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const messages = useMessagesContext();
  const { refresh: refreshSummary } = useSummaryContext();
  const { status } = useAuth();

  const markRequested = useRef(false);

  const item = messages.data?.find((message) => message.id === id) ?? null;
  const person =
    messages.box === 'inbox'
      ? item?.senderName ?? null
      : item?.recipientName ?? item?.senderName ?? null;
  const personLabel = messages.box === 'inbox' ? t('messages.from') : t('messages.to');

  // Mark unread inbox messages as read exactly once per opened message.
  useEffect(() => {
    if (!item || !id || messages.box !== 'inbox' || !item.unread || markRequested.current) return;
    markRequested.current = true;
    messages
      .markRead(id)
      .then(() => refreshSummary())
      .catch(() => {
        // Read state is best-effort; the row stays highlighted for a retry.
        markRequested.current = false;
      });
  }, [item, id, messages, refreshSummary]);

  // M4/N2: end the session on every screen — a dead session goes back to
  // sign-in instead of staying open with errors. The guards sit BELOW the
  // last hook of the screen (the student app's pattern): standing above
  // useRef/useEffect they threw "Rendered fewer hooks than expected" the
  // moment the session ended.
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notParent') return <Redirect href="/not-parent" />;

  const back = () => router.back();

  return (
    <Screen>
      <View style={[rowDir(isRTL), styles.header]}>
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <Feather name={isRTL ? 'arrow-right' : 'arrow-left'} size={22} color={theme.colors.primary} />
        </Pressable>
        <Text style={[styles.headerTitle, textDir(isRTL)]}>{t('messages.detailTitle')}</Text>
        <View style={styles.headerSpacer} />
      </View>

      {messages.loading && !messages.data ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color={theme.colors.primary} />
        </View>
      ) : !item ? (
        <EmptyState icon="mail" title={t('messages.notFound')} />
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Card>
            <View style={[rowDir(isRTL), styles.senderRow]}>
              <Avatar initials={initialsOf(person)} size={44} />
              <View style={styles.senderBody}>
                <Text style={[styles.senderRole, textDir(isRTL)]}>{personLabel}</Text>
                <Text style={[styles.senderName, textDir(isRTL)]}>{person ?? '—'}</Text>
                <Text style={styles.date}>{formatDateTime(item.createdAt, locale)}</Text>
              </View>
            </View>
            {item.subject ? (
              <Text style={[styles.subject, textDir(isRTL)]}>{item.subject}</Text>
            ) : null}
            <Text style={[styles.body, textDir(isRTL)]}>{item.body}</Text>
          </Card>
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.paper,
  },
  headerTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  headerSpacer: {
    width: 22,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
  },
  senderRow: {
    alignItems: 'center',
    gap: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  senderBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  senderRole: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  senderName: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  date: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  subject: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.ink,
    lineHeight: 23,
    marginBottom: theme.spacing.md,
  },
  body: {
    fontSize: 14,
    lineHeight: 24,
    color: theme.colors.ink,
  },
});

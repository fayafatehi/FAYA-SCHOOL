/**
 * Messages tab: inbox/sent toggle over GET /messages?box=… (sender/recipient,
 * subject, snippet, date, read state). Tapping a row opens the message detail
 * screen, which marks unread inbox messages as read. The header carries the
 * batch-2 "new message" action → /messages/compose stack screen.
 */
import React from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { useT } from '@/i18n';
import { useMessagesContext } from '@/lib/app-providers';
import { useAuth } from '@/lib/auth-context';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDateTime, initialsOf } from '@/lib/summary-utils';
import type { MessageBox } from '@/lib/use-summary';
import {
  Avatar,
  Card,
  EmptyState,
  ErrorState,
  StaleNotice,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Skeleton,
} from '@/components/ui';
import { theme } from '@/theme';

const BOXES: MessageBox[] = ['inbox', 'sent'];

export default function MessagesScreen() {
  const { t, locale, isRTL } = useT();
  const messages = useMessagesContext();
  const router = useRouter();
  const { status } = useAuth();

  // M4/N2: end the session on every screen — a dead session goes back to
  // sign-in instead of staying open with errors. The guards sit below the
  // last hook of the screen (the student app's pattern), never above one.
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notParent') return <Redirect href="/not-parent" />;

  const isEmpty = (messages.data?.length ?? 0) === 0;

  const emptyTitle = messages.box === 'sent' ? t('messages.emptySent') : t('messages.empty');

  return (
    <Screen>
      <ScreenHeader
        title={t('messages.title')}
        action={
          <PrimaryButton
            title={t('messages.newMessage')}
            onPress={() => router.push('/messages/compose')}
          />
        }
      />
      <View style={[rowDir(isRTL), styles.segment]}>
        {BOXES.map((box) => {
          const active = messages.box === box;
          return (
            <Pressable
              key={box}
              onPress={() => messages.setBox(box)}
              accessibilityRole="button"
              accessibilityLabel={box === 'inbox' ? t('messages.inbox') : t('messages.sent')}
              accessibilityState={{ selected: active }}
              style={({ pressed }) => [
                styles.segmentButton,
                active && styles.segmentButtonActive,
                { opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {box === 'inbox' ? t('messages.inbox') : t('messages.sent')}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {messages.loading && isEmpty ? (
        <View style={styles.listContent}>
          <Skeleton height={88} width="100%" radius={theme.radius.card} />
          <Skeleton height={88} width="100%" radius={theme.radius.card} />
          <Skeleton height={88} width="100%" radius={theme.radius.card} />
        </View>
      ) : messages.error && isEmpty ? (
        <ErrorState message={apiErrorText(messages.error, t)} onRetry={() => void messages.refresh()} />
      ) : (
        <FlatList
          data={messages.data ?? []}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={messages.stale ? <StaleNotice /> : undefined}
          refreshControl={
            <RefreshControl
              refreshing={messages.refreshing}
              onRefresh={() => void messages.refresh()}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary, theme.colors.accent]}
            />
          }
          renderItem={({ item }) => (
            <MessageRow
              item={item}
              box={messages.box}
              locale={locale}
              isRTL={isRTL}
              onPress={() => router.push(`/messages/${item.id}`)}
            />
          )}
          ListEmptyComponent={
            <EmptyState
              icon="mail"
              title={emptyTitle}
              hint={messages.box === 'inbox' ? t('messages.emptyHint') : undefined}
            />
          }
        />
      )}
    </Screen>
  );
}

function MessageRow({
  item,
  box,
  locale,
  isRTL,
  onPress,
}: {
  item: {
    id: string;
    subject: string | null;
    body: string;
    senderName: string;
    recipientName: string | null;
    createdAt: string | null;
    unread: boolean;
  };
  box: MessageBox;
  locale: 'en' | 'ar';
  isRTL: boolean;
  onPress: () => void;
}) {
  const { t } = useT();
  // Inbox rows show the sender; sent rows show the recipient.
  const person = box === 'inbox' ? item.senderName : item.recipientName ?? item.senderName;

  return (
    <Card style={styles.rowCard}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={item.subject ?? person}
        style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }]}
      >
        <View style={[rowDir(isRTL), styles.rowInner]}>
          <Avatar initials={initialsOf(person)} size={40} />
          <View style={styles.rowBody}>
            <View style={[rowDir(isRTL), styles.titleRow]}>
              <Text
                numberOfLines={1}
                style={[styles.sender, textDir(isRTL), item.unread && styles.senderUnread]}
              >
                {box === 'sent' ? `${t('messages.to')} ` : ''}
                {person}
              </Text>
              {item.unread ? <View style={styles.unreadDot} /> : null}
            </View>
            {item.subject ? (
              <Text
                numberOfLines={1}
                style={[styles.subject, textDir(isRTL), item.unread && styles.subjectUnread]}
              >
                {item.subject}
              </Text>
            ) : null}
            <Text numberOfLines={2} style={[styles.snippet, textDir(isRTL)]}>
              {item.body}
            </Text>
            <Text style={styles.date}>{formatDateTime(item.createdAt, locale)}</Text>
          </View>
        </View>
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  segment: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  segmentButton: {
    flex: 1,
    minHeight: theme.controlHeight,
    borderRadius: theme.radius.control,
    backgroundColor: theme.colors.paper,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
  },
  segmentButtonActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  segmentTextActive: {
    color: '#FFFFFF',
  },
  listContent: {
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    paddingBottom: theme.spacing.xl,
  },
  rowCard: {
    paddingVertical: theme.spacing.md,
  },
  rowInner: {
    gap: theme.spacing.md,
    alignItems: 'flex-start',
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  titleRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sender: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.ink,
  },
  senderUnread: {
    fontWeight: '800',
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: theme.colors.accent,
  },
  subject: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.primary,
  },
  subjectUnread: {
    fontWeight: '800',
  },
  snippet: {
    fontSize: 12,
    color: theme.colors.muted,
    lineHeight: 18,
  },
  date: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 2,
  },
});

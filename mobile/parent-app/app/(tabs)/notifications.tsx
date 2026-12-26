/**
 * Notifications tab: real list from GET /notifications (unread highlighted),
 * tap-to-mark-read (PATCH /{id}/read), mark-all (PATCH /read-all),
 * pull-to-refresh, loading skeletons and error/empty states.
 */
import React, { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect } from 'expo-router';
import { useT } from '@/i18n';
import { useNotifications } from '@/lib/use-summary';
import { useSummaryContext } from '@/lib/app-providers';
import { useAuth } from '@/lib/auth-context';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDateTime, localizedText } from '@/lib/summary-utils';
import type { NotificationItem } from '@/lib/types';
import {
  Card,
  EmptyState,
  ErrorBanner,
  ErrorState,
  StaleNotice,
  Pill,
  Screen,
  ScreenHeader,
  Skeleton,
  type FeatherName,
} from '@/components/ui';
import { theme } from '@/theme';

const NOTIFICATION_ICONS: Record<string, FeatherName> = {
  ANNOUNCEMENT: 'volume-2',
  INFO: 'info',
  WARNING: 'alert-triangle',
  SUCCESS: 'check-circle',
  ERROR: 'alert-circle',
  EVENT: 'calendar',
  ABSENCE: 'user-x',
  GRADE: 'award',
  ASSIGNMENT: 'clipboard',
  FEE: 'credit-card',
  MESSAGE: 'mail',
};

export default function NotificationsScreen() {
  const { t, locale, isRTL } = useT();
  const page = useNotifications();
  const { refresh: refreshSummary } = useSummaryContext();
  const [actionError, setActionError] = useState<string | null>(null);

  // M4/N2: end the session on every screen — a dead session goes back to
  // sign-in instead of staying open with errors. The guards sit below the
  // last hook of the screen (the student app's pattern), never above one.
  const { status } = useAuth();
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notParent') return <Redirect href="/not-parent" />;

  const markOne = async (id: string) => {
    setActionError(null);
    try {
      await page.markRead(id);
      void refreshSummary();
    } catch {
      setActionError(t('notifications.actionFailed'));
    }
  };

  const markAll = async () => {
    setActionError(null);
    try {
      await page.markAllRead();
      void refreshSummary();
    } catch {
      setActionError(t('notifications.actionFailed'));
    }
  };

  const headerAction =
    page.unreadCount > 0 ? (
      <Pressable
        onPress={() => void markAll()}
        accessibilityRole="button"
        accessibilityLabel={t('notifications.markAllRead')}
        style={({ pressed }) => [styles.markAllButton, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Text style={[styles.markAllText, textDir(isRTL)]}>{t('notifications.markAllRead')}</Text>
      </Pressable>
    ) : undefined;

  return (
    <Screen>
      <ScreenHeader title={t('notifications.title')} action={headerAction} />
      {actionError ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={actionError} onClose={() => setActionError(null)} />
        </View>
      ) : null}

      {page.loading && page.items.length === 0 ? (
        <View style={styles.listContent}>
          <Skeleton height={84} width="100%" radius={theme.radius.card} />
          <Skeleton height={84} width="100%" radius={theme.radius.card} />
          <Skeleton height={84} width="100%" radius={theme.radius.card} />
        </View>
      ) : page.error && page.items.length === 0 ? (
        <ErrorState message={apiErrorText(page.error, t)} onRetry={() => void page.refresh()} />
      ) : (
        <FlatList
          data={page.items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={page.stale ? <StaleNotice /> : undefined}
          refreshControl={
            <RefreshControl
              refreshing={page.refreshing}
              onRefresh={() => void page.refresh()}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary, theme.colors.accent]}
            />
          }
          renderItem={({ item }) => (
            <NotificationRow
              item={item}
              locale={locale}
              isRTL={isRTL}
              unreadLabel={t('notifications.unread')}
              onPress={item.readAt === null ? () => void markOne(item.id) : undefined}
            />
          )}
          ListEmptyComponent={
            <EmptyState icon="bell" title={t('notifications.empty')} hint={t('notifications.emptyHint')} />
          }
        />
      )}
    </Screen>
  );
}

function NotificationRow({
  item,
  locale,
  isRTL,
  unreadLabel,
  onPress,
}: {
  item: NotificationItem;
  locale: 'en' | 'ar';
  isRTL: boolean;
  unreadLabel: string;
  onPress?: () => void;
}) {
  const unread = item.readAt === null;
  const icon = NOTIFICATION_ICONS[item.type.toUpperCase()] ?? 'bell';
  const title = localizedText(item.title, item.titleAr, locale);
  const body = localizedText(item.body, item.bodyAr, locale);

  const content = (
    <View style={[styles.rowInner, rowDir(isRTL)]}>
      <View style={[styles.iconCircle, unread && styles.iconCircleUnread]}>
        <Feather name={icon} size={16} color={unread ? theme.colors.primary : theme.colors.muted} />
      </View>
      <View style={styles.rowBody}>
        <View style={[rowDir(isRTL), styles.titleRow]}>
          <Text
            numberOfLines={2}
            style={[styles.rowTitle, textDir(isRTL), unread && styles.rowTitleUnread]}
          >
            {title}
          </Text>
          {unread ? <Pill label={unreadLabel} tone="warn" /> : null}
        </View>
        {body ? (
          <Text numberOfLines={2} style={[styles.rowBodyText, textDir(isRTL)]}>
            {body}
          </Text>
        ) : null}
        <Text style={styles.rowDate}>{formatDateTime(item.createdAt, locale)}</Text>
      </View>
    </View>
  );

  return (
    <Card style={[styles.rowCard, unread && styles.rowCardUnread]}>
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={title}
          style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }]}
        >
          {content}
        </Pressable>
      ) : (
        content
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  bannerWrap: {
    paddingHorizontal: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
  listContent: {
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    paddingBottom: theme.spacing.xl,
  },
  markAllButton: {
    minHeight: theme.controlHeight,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.control,
    backgroundColor: theme.colors.primarySoft,
  },
  markAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  rowCard: {
    paddingVertical: theme.spacing.md,
  },
  rowCardUnread: {
    borderStartWidth: 3,
    borderStartColor: theme.colors.accent,
  },
  rowInner: {
    gap: theme.spacing.md,
    alignItems: 'flex-start',
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: theme.colors.mist,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleUnread: {
    backgroundColor: theme.colors.primarySoft,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  titleRow: {
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  rowTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.ink,
    lineHeight: 20,
  },
  rowTitleUnread: {
    fontWeight: '800',
  },
  rowBodyText: {
    fontSize: 12,
    color: theme.colors.muted,
    lineHeight: 18,
  },
  rowDate: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 2,
  },
});

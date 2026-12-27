/**
 * Homework (stack screen, STUDENT scope): assignment list with Upcoming/All
 * chips (GET /api/v1/assignments?upcoming=1 | unfiltered — the backend scopes
 * rows to the student's own class and inlines the own submission).
 * Rows: title, subject, localized due date with an overdue indicator,
 * submission badge per the locked contract (PENDING → neutral, SUBMITTED →
 * saffron, GRADED → teal, late → danger dot), score when graded, CLOSED lock.
 * Tapping a row opens the detail + submit screen. Pull-to-refresh, skeleton,
 * error/empty states everywhere.
 */
import React from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect, useRouter } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { useHomework } from '@/lib/use-summary';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDate, localizedText } from '@/lib/summary-utils';
import {
  SUBMISSION_LABEL_KEYS,
  SUBMISSION_TONES,
  homeworkRowOverdue,
  isClosedAssignment,
  isLateSubmissionView,
  submissionViewStatus,
  type SubmissionViewStatus,
} from '@/lib/homework-utils';
import type { HomeworkItem } from '@/lib/types';
import type { HomeworkFilter } from '@/lib/portal';
import {
  Card,
  EmptyState,
  ErrorState,
  StaleNotice,
  Pill,
  Screen,
  ScreenHeader,
  Skeleton,
  type PillTone,
} from '@/components/ui';
import { theme } from '@/theme';

const FILTERS: HomeworkFilter[] = ['upcoming', 'all'];

export default function HomeworkScreen() {
  const { t, locale, isRTL } = useT();
  const router = useRouter();
  const { status } = useAuth();
  const homework = useHomework();

  if (status === 'booting' || status === 'bootError') return null;
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;

  const items = homework.data ?? [];
  const isEmpty = items.length === 0;

  return (
    <Screen>
      <ScreenHeader title={t('homework.title')} />
      <View style={[rowDir(isRTL), styles.filterRow]}>
        {FILTERS.map((filter) => {
          const active = homework.filter === filter;
          const label = filter === 'upcoming' ? t('homework.filter.upcoming') : t('homework.filter.all');
          return (
            <Pressable
              key={filter}
              onPress={() => homework.setFilter(filter)}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: active }}
              style={({ pressed }) => [
                styles.filterChip,
                active && styles.filterChipActive,
                { opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {homework.loading && isEmpty ? (
        <View style={styles.listContent}>
          <Skeleton height={92} width="100%" radius={theme.radius.card} />
          <Skeleton height={92} width="100%" radius={theme.radius.card} />
          <Skeleton height={92} width="100%" radius={theme.radius.card} />
        </View>
      ) : homework.error && isEmpty ? (
        <ErrorState message={apiErrorText(homework.error, t)} onRetry={() => void homework.refresh()} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={homework.stale ? <StaleNotice /> : undefined}
          refreshControl={
            <RefreshControl
              refreshing={homework.refreshing}
              onRefresh={() => void homework.refresh()}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary, theme.colors.accent]}
            />
          }
          renderItem={({ item }) => (
            <HomeworkRow
              item={item}
              locale={locale}
              isRTL={isRTL}
              dueLabel={t('overview.dueOn')}
              overdueLabel={t('homework.overdue')}
              scoreLabel={t('overview.score')}
              onPress={() => router.push(`/homework/${item.id}`)}
            />
          )}
          ListEmptyComponent={
            <EmptyState icon="clipboard" title={t('homework.empty')} hint={t('homework.emptyHint')} />
          }
        />
      )}
    </Screen>
  );
}

// ------------------------------------------------------------- row pieces

function HomeworkRow({
  item,
  locale,
  isRTL,
  dueLabel,
  overdueLabel,
  scoreLabel,
  onPress,
}: {
  item: HomeworkItem;
  locale: 'en' | 'ar';
  isRTL: boolean;
  dueLabel: string;
  overdueLabel: string;
  scoreLabel: string;
  onPress: () => void;
}) {
  const { t } = useT();
  const status: SubmissionViewStatus = submissionViewStatus(item.mySubmission);
  const overdue = homeworkRowOverdue(item, new Date());
  const late = isLateSubmissionView(item.mySubmission);
  const closed = isClosedAssignment(item);
  const score = item.mySubmission?.score;
  const subject = localizedText(item.subject?.name, item.subject?.nameAr, locale);

  const metaParts = [
    subject,
    item.dueDate ? `${dueLabel} ${formatDate(item.dueDate, locale)}` : '',
    `${t('overview.maxScore')} ${item.maxScore}`,
  ].filter((part) => part.trim().length > 0);

  return (
    <Card style={styles.rowCard}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={localizedText(item.title, item.titleAr, locale)}
        style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }]}
      >
        <View style={styles.rowInner}>
          <View style={styles.rowBody}>
            <View style={[rowDir(isRTL), styles.titleRow]}>
              <Text numberOfLines={2} style={[styles.rowTitle, textDir(isRTL)]}>
                {localizedText(item.title, item.titleAr, locale)}
              </Text>
              {closed ? (
                <View style={[rowDir(isRTL), styles.closedChip]}>
                  <Feather name="lock" size={11} color={theme.colors.muted} />
                  <Text style={styles.closedChipText}>{t('homework.closed')}</Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={[styles.rowMeta, textDir(isRTL)]}>
              {metaParts.join(' · ')}
            </Text>
            <View style={[rowDir(isRTL), styles.badgeRow]}>
              <Pill label={t(SUBMISSION_LABEL_KEYS[status])} tone={SUBMISSION_TONES[status] as PillTone} />
              {late ? (
                <View style={[rowDir(isRTL), styles.lateChip]}>
                  <View style={styles.lateDot} />
                  <Text style={[styles.lateText, textDir(isRTL)]}>{t('homework.lateBadge')}</Text>
                </View>
              ) : null}
              {overdue ? (
                <View style={[rowDir(isRTL), styles.lateChip]}>
                  <Feather name="alert-triangle" size={12} color={theme.colors.danger} />
                  <Text style={[styles.overdueText, textDir(isRTL)]}>{overdueLabel}</Text>
                </View>
              ) : null}
              {status === 'graded' && score !== null && score !== undefined ? (
                <Text style={[styles.scoreText, textDir(isRTL)]}>
                  {scoreLabel}: {score}
                </Text>
              ) : null}
            </View>
          </View>
          <Feather name={isRTL ? 'chevron-left' : 'chevron-right'} size={18} color={theme.colors.muted} />
        </View>
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  filterRow: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  filterChip: {
    minHeight: theme.controlHeight,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  filterText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  filterTextActive: {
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
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  rowTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.ink,
    lineHeight: 20,
  },
  closedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.mist,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm + 2,
    paddingVertical: 3,
  },
  closedChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  rowMeta: {
    fontSize: 12,
    color: theme.colors.muted,
    lineHeight: 17,
  },
  badgeRow: {
    gap: theme.spacing.sm,
    alignItems: 'center',
    marginTop: theme.spacing.xs,
    flexWrap: 'wrap',
  },
  lateChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  lateDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.danger,
  },
  lateText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.danger,
  },
  overdueText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.danger,
  },
  scoreText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.success,
  },
});

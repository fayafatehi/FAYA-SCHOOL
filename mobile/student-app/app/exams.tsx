/**
 * Exams (stack screen, STUDENT scope): online-exam list for the student's
 * class (GET /api/v1/exams — the backend scopes rows server-side, sorted by
 * examDate asc, DRAFT hidden). Rows: status chip per the locked contract
 * (PUBLISHED teal, SCHEDULED saffron, CLOSED muted), exam type, title,
 * formatted exam date, duration and total score, plus a "Take exam" CTA on
 * open exams. Tapping a row opens the detail screen.
 */
import React from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect, useRouter } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { useExams } from '@/lib/use-summary';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDate, localizedText } from '@/lib/summary-utils';
import { examStatusChip, examTypeKey } from '@/lib/exam-utils';
import type { ExamListItem } from '@/lib/types';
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

export default function ExamsScreen() {
  const { t, locale, isRTL } = useT();
  const router = useRouter();
  const { status } = useAuth();
  const exams = useExams();

  if (status === 'booting' || status === 'bootError') return null;
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;

  const items = exams.data ?? [];
  const isEmpty = items.length === 0;

  return (
    <Screen>
      <ScreenHeader title={t('exams.title')} />
      {exams.loading && isEmpty ? (
        <View style={styles.listContent}>
          <Skeleton height={110} width="100%" radius={theme.radius.card} />
          <Skeleton height={110} width="100%" radius={theme.radius.card} />
          <Skeleton height={110} width="100%" radius={theme.radius.card} />
        </View>
      ) : exams.error && isEmpty ? (
        <ErrorState message={apiErrorText(exams.error, t)} onRetry={() => void exams.refresh()} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={exams.stale ? <StaleNotice /> : undefined}
          refreshControl={
            <RefreshControl
              refreshing={exams.refreshing}
              onRefresh={() => void exams.refresh()}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary, theme.colors.accent]}
            />
          }
          renderItem={({ item }) => (
            <ExamRow
              exam={item}
              locale={locale}
              isRTL={isRTL}
              durationLabel={t('exams.duration', { count: item.durationMin ?? 0 })}
              totalScoreLabel={t('exams.totalScore')}
              takeCta={t('exams.takeCta')}
              onPress={() => router.push(`/exams/${item.id}`)}
            />
          )}
          ListEmptyComponent={
            <EmptyState icon="file-text" title={t('exams.empty')} hint={t('exams.emptyHint')} />
          }
        />
      )}
    </Screen>
  );
}

// ------------------------------------------------------------- row pieces

function ExamRow({
  exam,
  locale,
  isRTL,
  durationLabel,
  totalScoreLabel,
  takeCta,
  onPress,
}: {
  exam: ExamListItem;
  locale: 'en' | 'ar';
  isRTL: boolean;
  durationLabel: string;
  totalScoreLabel: string;
  takeCta: string;
  onPress: () => void;
}) {
  const { t } = useT();
  const chip = examStatusChip(exam.status);
  const typeKey = examTypeKey(exam.type);
  const statusLabel = chip.labelKey ? t(chip.labelKey) : exam.status || '—';
  const typeLabel = typeKey ? t(typeKey) : exam.type;
  const subject = localizedText(exam.subject?.name, exam.subject?.nameAr, locale);
  const date = exam.examDate ? formatDate(exam.examDate, locale) : '';

  const metaParts = [
    subject,
    typeLabel,
    date,
    exam.durationMin !== null ? durationLabel : '',
    exam.totalScore !== null ? `${totalScoreLabel} ${exam.totalScore}` : '',
  ].filter((part) => part.trim().length > 0);

  const open = String(exam.status ?? '').trim().toUpperCase() === 'PUBLISHED';

  return (
    <Card style={styles.rowCard}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={localizedText(exam.title, exam.titleAr, locale)}
        style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }]}
      >
        <View style={styles.rowInner}>
          <View style={[rowDir(isRTL), styles.statusRow]}>
            <Pill label={statusLabel} tone={chip.tone as PillTone} />
            <Text numberOfLines={1} style={[styles.typeText, textDir(isRTL)]}>
              {typeLabel}
            </Text>
          </View>
          <Text numberOfLines={2} style={[styles.rowTitle, textDir(isRTL)]}>
            {localizedText(exam.title, exam.titleAr, locale)}
          </Text>
          <Text numberOfLines={1} style={[styles.rowMeta, textDir(isRTL)]}>
            {metaParts.join(' · ')}
          </Text>
          {open ? (
            <View style={[rowDir(isRTL), styles.ctaRow]}>
              <Text style={[styles.ctaText, textDir(isRTL)]}>{takeCta}</Text>
              <Feather name={isRTL ? 'chevron-left' : 'chevron-right'} size={16} color={theme.colors.primary} />
            </View>
          ) : null}
        </View>
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  listContent: {
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    paddingBottom: theme.spacing.xl,
  },
  rowCard: {
    paddingVertical: theme.spacing.md,
  },
  rowInner: {
    gap: theme.spacing.xs,
  },
  statusRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  typeText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.ink,
    lineHeight: 21,
    marginTop: theme.spacing.xs,
  },
  rowMeta: {
    fontSize: 12,
    color: theme.colors.muted,
    lineHeight: 17,
    marginTop: 2,
  },
  ctaRow: {
    alignItems: 'center',
    gap: 4,
    marginTop: theme.spacing.sm,
    minHeight: theme.controlHeight,
    justifyContent: 'center',
  },
  ctaText: {
    fontSize: 13,
    fontWeight: '800',
    color: theme.colors.primary,
  },
});

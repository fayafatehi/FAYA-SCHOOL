/**
 * Report cards (stack screen, STUDENT self-view): published term report cards
 * (GET /api/v1/report-cards — the backend resolves the session's own student;
 * published-only, empty items possible). Each card: term name, average %,
 * rank, GPA, letter badge, comment blockquote, published date and an
 * expandable subject-breakdown list (subject, average, letter, record count,
 * "weighted" tag). Loading skeleton, error retry and the empty state.
 */
import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { useReportCards } from '@/lib/use-summary';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDateTime, localizedText } from '@/lib/summary-utils';
import { averageDisplay, letterBadgeColor, sortLines } from '@/lib/report-card-utils';
import type { ReportCard, ReportCardLine } from '@/lib/types';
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

export default function ReportCardsScreen() {
  const { t } = useT();
  const { status } = useAuth();
  const cards = useReportCards();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (status === 'booting' || status === 'bootError') return null;
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;

  const items = cards.data ?? [];
  const isEmpty = items.length === 0;

  return (
    <Screen>
      <ScreenHeader title={t('reportCards.title')} />
      {cards.loading && isEmpty ? (
        <View style={styles.listContent}>
          <Skeleton height={200} width="100%" radius={theme.radius.card} />
          <Skeleton height={200} width="100%" radius={theme.radius.card} />
        </View>
      ) : cards.error && isEmpty ? (
        <ErrorState message={apiErrorText(cards.error, t)} onRetry={() => void cards.refresh()} />
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={isEmpty ? styles.contentEmpty : styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={cards.refreshing}
              onRefresh={() => void cards.refresh()}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary, theme.colors.accent]}
            />
          }
        >
          {cards.stale && !isEmpty ? <StaleNotice /> : null}
          {isEmpty ? (
            <EmptyState
              icon="award"
              title={t('reportCards.empty')}
              hint={t('reportCards.emptyHint')}
            />
          ) : (
            items.map((card) => (
              <ReportCardView
                key={card.id}
                card={card}
                expanded={expandedId === card.id}
                onToggle={() => setExpandedId((prev) => (prev === card.id ? null : card.id))}
              />
            ))
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

// ------------------------------------------------------------- card pieces

function ReportCardView({ card, expanded, onToggle }: { card: ReportCard; expanded: boolean; onToggle: () => void }) {
  const { t, locale, isRTL } = useT();
  const average = averageDisplay(card.average);
  const letter = card.letter;
  const lines = sortLines(card.lines);

  return (
    <Card style={styles.card}>
      <Text style={[styles.termName, textDir(isRTL)]}>
        {card.term?.name || t('reportCards.title')}
      </Text>
      {card.publishedAt ? (
        <Text style={[styles.publishedLine, textDir(isRTL)]}>
          {t('reportCards.publishedOn')} {formatDateTime(card.publishedAt, locale)}
        </Text>
      ) : null}

      <View style={[rowDir(isRTL), styles.statRow]}>
        <StatBlock
          label={t('reportCards.average')}
          value={average !== null ? `${average}%` : '—'}
          isRTL={isRTL}
        />
        <StatBlock
          label={t('reportCards.rank')}
          value={card.rank !== null ? `#${card.rank}` : '—'}
          isRTL={isRTL}
        />
        <StatBlock label={t('reportCards.gpa')} value={`${card.gpa}`} isRTL={isRTL} />
        {letter ? (
          <View style={styles.letterBox}>
            <Pill label={letter} tone={letterBadgeColor(letter) as PillTone} />
          </View>
        ) : null}
      </View>

      {card.comment ? (
        <View style={styles.quoteBox}>
          <Text style={[styles.quoteLabel, textDir(isRTL)]}>{t('reportCards.comment')}</Text>
          <Text style={[styles.quoteText, textDir(isRTL)]}>{card.comment}</Text>
        </View>
      ) : null}

      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={t('reportCards.subjects')}
        accessibilityState={{ expanded }}
        style={({ pressed }) => [rowDir(isRTL), styles.subjectsHeader, { opacity: pressed ? 0.75 : 1 }]}
      >
        <Text style={[styles.subjectsTitle, textDir(isRTL)]}>{t('reportCards.subjects')}</Text>
        <Feather
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={theme.colors.muted}
        />
      </Pressable>

      {expanded ? (
        lines.length === 0 ? (
          <Text style={[styles.noLines, textDir(isRTL)]}>{t('reportCards.empty')}</Text>
        ) : (
          <View style={styles.linesStack}>
            {lines.map((line) => (
              <SubjectLine
                key={line.classSubjectId || line.subject?.name || 'line'}
                line={line}
                locale={locale}
                isRTL={isRTL}
              />
            ))}
          </View>
        )
      ) : null}
    </Card>
  );
}

function StatBlock({ label, value, isRTL }: { label: string; value: string; isRTL: boolean }) {
  return (
    <View style={styles.statBlock}>
      <Text style={[styles.statLabel, textDir(isRTL)]}>{label}</Text>
      <Text style={[styles.statValue, textDir(isRTL)]}>{value}</Text>
    </View>
  );
}

function SubjectLine({
  line,
  locale,
  isRTL,
}: {
  line: ReportCardLine;
  locale: 'en' | 'ar';
  isRTL: boolean;
}) {
  const { t } = useT();
  const average = averageDisplay(line.average);
  return (
    <View style={styles.lineRow}>
      <View style={[rowDir(isRTL), styles.lineTop]}>
        <Text numberOfLines={1} style={[styles.lineSubject, textDir(isRTL)]}>
          {localizedText(line.subject?.name, line.subject?.nameAr, locale)}
        </Text>
        <View style={[rowDir(isRTL), styles.lineBadges]}>
          {line.weighted ? (
            <View style={styles.weightedChip}>
              <Text style={styles.weightedText}>{t('reportCards.weighted')}</Text>
            </View>
          ) : null}
          {line.letter ? (
            <Pill label={line.letter} tone={letterBadgeColor(line.letter) as PillTone} />
          ) : null}
        </View>
      </View>
      <Text style={[styles.lineMeta, textDir(isRTL)]}>
        {[
          t('reportCards.records', { count: line.recordCount }),
          average !== null ? `${average}%` : '—',
        ].join(' · ')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  listContent: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
  },
  contentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  card: {
    gap: theme.spacing.md,
  },
  termName: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  publishedLine: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  statRow: {
    alignItems: 'center',
    gap: theme.spacing.lg,
    backgroundColor: theme.colors.mist,
    borderRadius: theme.radius.control,
    padding: theme.spacing.md,
  },
  statBlock: {
    minWidth: 72,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.ink,
    marginTop: 2,
  },
  letterBox: {
    marginLeft: 'auto',
  },
  quoteBox: {
    borderStartWidth: 3,
    borderStartColor: theme.colors.accent,
    paddingStart: theme.spacing.md,
    gap: theme.spacing.xs,
  },
  quoteLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  quoteText: {
    fontSize: 14,
    color: theme.colors.ink,
    lineHeight: 21,
  },
  subjectsHeader: {
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: theme.controlHeight,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.border,
  },
  subjectsTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  noLines: {
    fontSize: 13,
    color: theme.colors.muted,
    paddingVertical: theme.spacing.sm,
  },
  linesStack: {
    gap: theme.spacing.md,
  },
  lineRow: {
    gap: theme.spacing.xs,
    paddingBottom: theme.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.border,
  },
  lineTop: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  lineSubject: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  lineBadges: {
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  weightedChip: {
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm + 2,
    paddingVertical: 3,
  },
  weightedText: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.accent,
  },
  lineMeta: {
    fontSize: 12,
    color: theme.colors.muted,
  },
});

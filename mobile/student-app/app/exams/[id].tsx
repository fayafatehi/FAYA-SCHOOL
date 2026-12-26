/**
 * Exam detail (stack screen, STUDENT scope): GET /api/v1/exams/{id} — meta
 * card (subject, type, date, duration, total score, question count, term,
 * class, shuffle flags), best-score highlight, the own results list
 * (attempt number, status chip, score/grade when published) and the attempt
 * CTA: activeAttempt → "Resume attempt"; PUBLISHED → "Start attempt" unless
 * the closing time has passed or the attempts are used up (each shows its
 * own hint words — EXAM_CLOSED / NO_ATTEMPTS_LEFT); SCHEDULED → "Not open
 * yet" hint with the mirrored opensAt (examDate−15min); CLOSED → hint only.
 * 403/404 render as error/not-found states. Refreshes on focus so returning
 * from a submitted attempt updates results immediately.
 */
import React, { useCallback, useRef } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { useExamDetail } from '@/lib/use-summary';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDate, formatDateTime, localizedText } from '@/lib/summary-utils';
import { attemptStatusChip, examStatusChip, examTypeKey, isAttemptOpen } from '@/lib/exam-utils';
import type { ExamDetail, ExamResultRow } from '@/lib/types';
import {
  BackHeader,
  Card,
  EmptyState,
  ErrorState,
  StaleNotice,
  Pill,
  PrimaryButton,
  Screen,
  SectionTitle,
  Skeleton,
  type PillTone,
} from '@/components/ui';
import { theme } from '@/theme';

export default function ExamDetailScreen() {
  const { t, locale, isRTL } = useT();
  const { status } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : (params.id ?? '');
  const detail = useExamDetail(id);

  // A submitted attempt changes results/activeAttempt; refresh when the
  // detail regains focus (cheap single GET, same pattern as the course
  // detail) without clobbering the very first load with a spinner.
  const detailRef = useRef(detail);
  detailRef.current = detail;
  useFocusEffect(
    useCallback(() => {
      const current = detailRef.current;
      if (current.data) void current.refresh();
    }, []),
  );

  if (status === 'booting' || status === 'bootError') return null;
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;

  const exam = detail.data;

  const renderBody = () => {
    if (detail.loading && !exam) {
      return <DetailSkeleton />;
    }
    if (detail.error && !exam) {
      if (detail.error.status === 404) {
        return <EmptyState icon="file-text" title={t('exams.notFound')} />;
      }
      return <ErrorState message={apiErrorText(detail.error, t)} onRetry={() => void detail.refresh()} />;
    }
    if (!exam) {
      return <EmptyState icon="file-text" title={t('exams.notFound')} />;
    }

    const chip = examStatusChip(exam.status);
    const typeKey = examTypeKey(exam.type);
    const subject = localizedText(exam.subject?.name, exam.subject?.nameAr, locale);
    const className = localizedText(exam.classRoom?.name, exam.classRoom?.nameAr, locale);

    return (
      <View style={styles.stack}>
        <Card style={styles.headerCard}>
          <View style={[rowDir(isRTL), styles.statusRow]}>
            <Pill
              label={chip.labelKey ? t(chip.labelKey) : exam.status || '—'}
              tone={chip.tone as PillTone}
            />
            {typeKey ? <Text style={[styles.typeText, textDir(isRTL)]}>{t(typeKey)}</Text> : null}
          </View>
          <Text style={[styles.title, textDir(isRTL)]}>
            {localizedText(exam.title, exam.titleAr, locale)}
          </Text>
          {subject ? (
            <View style={styles.subjectRow}>
              <Pill label={subject} tone="info" />
            </View>
          ) : null}
          <View style={styles.metaStack}>
            {exam.examDate ? (
              <MetaRow
                isRTL={isRTL}
                icon="calendar"
                label={`${t('exams.date')}: ${formatDate(exam.examDate, locale)}`}
              />
            ) : null}
            {exam.durationMin !== null ? (
              <MetaRow
                isRTL={isRTL}
                icon="clock"
                label={t('exams.duration', { count: exam.durationMin })}
              />
            ) : null}
            {exam.closesAt ? (
              <MetaRow
                isRTL={isRTL}
                icon="clock"
                label={`${t('exams.closesAt')}: ${formatDateTime(exam.closesAt, locale)}`}
              />
            ) : null}
            {exam.maxAttempts !== null ? (
              <MetaRow
                isRTL={isRTL}
                icon="repeat"
                label={t('exams.attemptsUsed', { used: exam.attemptsUsed ?? 0, max: exam.maxAttempts })}
              />
            ) : null}
            {exam.totalScore !== null ? (
              <MetaRow isRTL={isRTL} icon="award" label={`${t('exams.totalScore')}: ${exam.totalScore}`} />
            ) : null}
            <MetaRow
              isRTL={isRTL}
              icon="help-circle"
              label={t('exams.questions', { count: exam.questionCount })}
            />
            {exam.term?.name ? (
              <MetaRow isRTL={isRTL} icon="layers" label={`${t('exams.term')}: ${exam.term.name}`} />
            ) : null}
            {className ? (
              <MetaRow isRTL={isRTL} icon="users" label={`${t('settings.class')}: ${className}`} />
            ) : null}
          </View>
          {exam.shuffleQuestions || exam.shuffleOptions ? (
            <View style={[rowDir(isRTL), styles.shuffleRow]}>
              {exam.shuffleQuestions ? <ShuffleChip label={t('exams.shuffleQuestions')} /> : null}
              {exam.shuffleOptions ? <ShuffleChip label={t('exams.shuffleOptions')} /> : null}
            </View>
          ) : null}
        </Card>

        {exam.bestScore !== null ? (
          <Card style={styles.bestCard}>
            <Text style={[styles.bestLabel, textDir(isRTL)]}>{t('exams.bestScore')}</Text>
            <View style={[rowDir(isRTL), styles.bestRow]}>
              <Text style={styles.bestValue}>{exam.bestScore}</Text>
              {exam.totalScore !== null ? (
                <Text style={styles.bestMax}>/ {exam.totalScore}</Text>
              ) : null}
            </View>
          </Card>
        ) : null}

        <ResultsCard exam={exam} />

        <AttemptAction exam={exam} now={new Date()} />
      </View>
    );
  };

  return (
    <Screen>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={detail.refreshing}
            onRefresh={() => void detail.refresh()}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary, theme.colors.accent]}
          />
        }
      >
        {detail.stale && detail.data ? <StaleNotice /> : null}
        <BackHeader title={t('exams.title')} />
        {renderBody()}
      </ScrollView>
    </Screen>
  );
}

// --------------------------------------------------------------- meta row

function MetaRow({
  icon,
  label,
  isRTL,
}: {
  icon: 'calendar' | 'clock' | 'award' | 'help-circle' | 'layers' | 'users' | 'repeat';
  label: string;
  isRTL: boolean;
}) {
  return (
    <View style={[rowDir(isRTL), styles.metaRow]}>
      <Feather name={icon} size={13} color={theme.colors.muted} />
      <Text style={[styles.metaText, textDir(isRTL)]}>{label}</Text>
    </View>
  );
}

function ShuffleChip({ label }: { label: string }) {
  return (
    <View style={styles.shuffleChip}>
      <Feather name="shuffle" size={12} color={theme.colors.accent} />
      <Text style={styles.shuffleText}>{label}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- results

function ResultsCard({ exam }: { exam: ExamDetail }) {
  const { t, locale, isRTL } = useT();
  const results = exam.results;
  return (
    <Card>
      <SectionTitle>{t('exams.results')}</SectionTitle>
      {results.length === 0 ? (
        <Text style={[styles.mutedText, textDir(isRTL)]}>{t('exams.noResults')}</Text>
      ) : (
        <View style={styles.resultStack}>
          {results.map((row) => (
            <ResultRow key={row.id} row={row} locale={locale} isRTL={isRTL} />
          ))}
        </View>
      )}
    </Card>
  );
}

function ResultRow({
  row,
  locale,
  isRTL,
}: {
  row: ExamResultRow;
  locale: 'en' | 'ar';
  isRTL: boolean;
}) {
  const { t } = useT();
  const chip = attemptStatusChip(row.status);
  const scoreLabel = row.published && row.score !== null ? `${t('overview.score')}: ${row.score}` : '';
  const gradeLabel = row.published && row.grade ? row.grade : '';

  return (
    <View style={styles.resultRow}>
      <View style={[rowDir(isRTL), styles.resultTopRow]}>
        <Text style={[styles.resultAttempt, textDir(isRTL)]}>
          {t('exams.attemptNo', { count: row.attemptNo })}
        </Text>
        <Pill label={chip.labelKey ? t(chip.labelKey) : row.status || '—'} tone={chip.tone as PillTone} />
      </View>
      {row.submittedAt ? (
        <Text style={[styles.resultMeta, textDir(isRTL)]}>
          {t('homework.detail.submittedOn')} {formatDateTime(row.submittedAt, locale)}
        </Text>
      ) : null}
      {scoreLabel || gradeLabel ? (
        <View style={[rowDir(isRTL), styles.resultScoreRow]}>
          {scoreLabel ? (
            <Text style={[styles.resultScore, textDir(isRTL)]}>{scoreLabel}</Text>
          ) : null}
          {gradeLabel ? <Pill label={gradeLabel} tone="ok" /> : null}
        </View>
      ) : null}
    </View>
  );
}

// ----------------------------------------------------------- attempt CTA

function AttemptAction({
  exam,
  now,
}: {
  exam: ExamDetail;
  now: Date;
}) {
  const { t, locale, isRTL } = useT();
  const status = String(exam.status ?? '').trim().toUpperCase();

  const hint = (text: string) => (
    <View style={[rowDir(isRTL), styles.hintBanner]}>
      <Feather name="clock" size={16} color={theme.colors.accent} />
      <Text style={[styles.hintText, textDir(isRTL)]}>{text}</Text>
    </View>
  );

  if (exam.activeAttempt) {
    return (
      <PrimaryButton
        title={t('exams.resumeAttempt')}
        onPress={() => router.push(`/exams/${exam.id}/take`)}
        accessibilityLabel={t('exams.resumeAttempt')}
      />
    );
  }
  if (status === 'CLOSED') {
    return hint(t('exams.closedHint'));
  }
  if (status === 'PUBLISHED') {
    const closedByTime = exam.closesAt
      ? new Date(exam.closesAt).getTime() <= now.getTime()
      : false;
    const attemptsLeft =
      exam.maxAttempts !== null && exam.attemptsUsed !== null
        ? exam.attemptsUsed < exam.maxAttempts
        : true;
    // No Start button when the exam is closed or the attempts are used up —
    // each with its own words (the server stays the final authority).
    if (closedByTime) return hint(t('exams.closedHint'));
    if (!attemptsLeft) return hint(t('exams.noAttemptsHint', { max: exam.maxAttempts ?? 0 }));
    return (
      <PrimaryButton
        title={t('exams.startAttempt')}
        onPress={() => router.push(`/exams/${exam.id}/take`)}
        accessibilityLabel={t('exams.startAttempt')}
      />
    );
  }
  if (status === 'SCHEDULED') {
    const window = isAttemptOpen({ status: exam.status, examDate: exam.examDate }, now);
    const opensLabel = window.opensAt
      ? t('exams.opensOn', { datetime: formatDateTime(window.opensAt.toISOString(), locale) })
      : t('exams.notOpenYet');
    return hint(`${t('exams.notOpenYet')} · ${opensLabel}`);
  }
  return null;
}

function DetailSkeleton() {
  return (
    <View style={styles.stack}>
      <Card>
        <Skeleton height={20} width={90} radius={theme.radius.pill} />
        <Skeleton height={22} width="65%" />
        <Skeleton height={20} width={110} radius={theme.radius.pill} />
        <Skeleton height={14} width="55%" />
        <Skeleton height={14} width="45%" />
        <Skeleton height={14} width="50%" />
      </Card>
      <Card>
        <Skeleton height={16} width="40%" />
        <Skeleton height={14} width="70%" />
      </Card>
      <Skeleton height={56} width="100%" radius={theme.radius.card} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingBottom: theme.spacing.xl,
  },
  stack: {
    paddingHorizontal: theme.spacing.lg,
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
  },
  headerCard: {
    gap: theme.spacing.sm,
  },
  statusRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  typeText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.ink,
    lineHeight: 27,
  },
  subjectRow: {
    marginTop: theme.spacing.xs,
  },
  metaStack: {
    gap: theme.spacing.xs,
    marginTop: theme.spacing.xs,
  },
  metaRow: {
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  metaText: {
    fontSize: 13,
    color: theme.colors.muted,
    fontWeight: '600',
  },
  shuffleRow: {
    gap: theme.spacing.sm,
    flexWrap: 'wrap',
    marginTop: theme.spacing.xs,
  },
  shuffleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm + 2,
    paddingVertical: 3,
  },
  shuffleText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.accent,
  },
  bestCard: {
    gap: theme.spacing.xs,
  },
  bestLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  bestRow: {
    alignItems: 'baseline',
    gap: theme.spacing.sm,
  },
  bestValue: {
    fontSize: 30,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  bestMax: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  resultStack: {
    gap: theme.spacing.md,
  },
  resultRow: {
    gap: theme.spacing.xs,
    paddingBottom: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.border,
  },
  resultTopRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  resultAttempt: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  resultMeta: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  resultScoreRow: {
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginTop: 2,
  },
  resultScore: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.success,
  },
  mutedText: {
    fontSize: 13,
    color: theme.colors.muted,
    paddingVertical: theme.spacing.md,
  },
  hintBanner: {
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.control,
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
    alignItems: 'center',
  },
  hintText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.ink,
  },
});

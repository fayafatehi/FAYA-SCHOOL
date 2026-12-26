/**
 * Overview (home tab): child switcher chips + per-child stat cards
 * (attendance bar, absences, outstanding balance) + upcoming assignments and
 * recent grades lists, plus the batch-2 quick actions (Fees / Absences /
 * Appointments stack screens). Loading skeletons, error retry, empty states
 * and pull-to-refresh are all wired to the shared portal summary resource.
 */
import React from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect, useRouter } from 'expo-router';
import { useT } from '@/i18n';
import { useChildSelection, useSummaryContext } from '@/lib/app-providers';
import { useAuth } from '@/lib/auth-context';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import {
  assignmentStatus,
  attendancePercent,
  formatDate,
  formatMoney,
  gradeTypeKey,
  initialsOf,
  localizedText,
  percentScore,
  type AssignmentStatus,
} from '@/lib/summary-utils';
import type { RecentGrade, UpcomingAssignment } from '@/lib/types';
import {
  Card,
  Chip,
  EmptyState,
  ErrorState,
  StaleNotice,
  Pill,
  ProgressBar,
  Screen,
  ScreenHeader,
  SectionTitle,
  Skeleton,
  type PillTone,
} from '@/components/ui';
import { theme } from '@/theme';

export default function OverviewScreen() {
  const { t, locale, isRTL } = useT();
  const router = useRouter();
  const summary = useSummaryContext();
  const childSelection = useChildSelection();

  // M4/N2: end the session on every screen — a dead session goes back to
  // sign-in instead of staying open with errors. The guards sit below the
  // last hook of the screen (the student app's pattern), never above one.
  const { status } = useAuth();
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notParent') return <Redirect href="/not-parent" />;

  const children = summary.data?.children ?? [];
  const selected = childSelection.selectedIndex;
  const child = childSelection.selected;
  const attendance = attendancePercent(child?.attendanceRate);

  const statusTone: Record<AssignmentStatus, PillTone> = {
    graded: 'ok',
    submitted: 'info',
    pending: 'warn',
    not_submitted: 'danger',
  };
  const statusLabel: Record<AssignmentStatus, string> = {
    graded: t('overview.graded'),
    submitted: t('overview.submitted'),
    pending: t('overview.pending'),
    not_submitted: t('overview.notSubmitted'),
  };

  const renderBody = () => {
    if (summary.loading && !summary.data) {
      return <OverviewSkeleton />;
    }
    if (summary.error && !summary.data) {
      return <ErrorState message={apiErrorText(summary.error, t)} onRetry={() => void summary.refresh()} />;
    }
    return (
      <View style={styles.stack}>
        {summary.stale && summary.data ? <StaleNotice /> : null}
        <QuickActions onOpenFees={() => router.push('/fees')} onOpenAbsences={() => router.push('/absences')} onOpenAppointments={() => router.push('/appointments')} />
        {children.length === 0 || !child ? (
          <EmptyState
            icon="users"
            title={t('overview.noChildren')}
            hint={t('overview.noChildrenHint')}
          />
        ) : (
          <React.Fragment>
            <SectionTitle>{t('overview.myChildren')}</SectionTitle>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.chipsRow, rowDir(isRTL)]}
            >
              {children.map((entry, index) => (
                <Chip
                  key={entry.studentId}
                  selected={index === selected}
                  onPress={() => childSelection.setSelectedIndex(index)}
                  label={localizedText(entry.fullName, entry.fullNameAr, locale)}
                  sublabel={
                    entry.classRoom && entry.classRoom.name
                      ? localizedText(entry.classRoom.name, entry.classRoom.nameAr, locale)
                      : entry.studentNo
                  }
                  initials={initialsOf(localizedText(entry.fullName, entry.fullNameAr, locale))}
                />
              ))}
            </ScrollView>

        <View style={[styles.statsRow, rowDir(isRTL)]}>
          <Card style={styles.statCard}>
            <Text style={[styles.statLabel, textDir(isRTL)]}>{t('overview.attendance')}</Text>
            {attendance === null ? (
              <Text style={[styles.statValue, styles.statMuted, textDir(isRTL)]}>
                {t('overview.attendanceNoData')}
              </Text>
            ) : (
              <React.Fragment>
                <Text style={[styles.statValue, textDir(isRTL)]}>{attendance}%</Text>
                <ProgressBar ratio={attendance / 100} />
              </React.Fragment>
            )}
          </Card>
          <Card style={styles.statCard}>
            <Text style={[styles.statLabel, textDir(isRTL)]}>{t('overview.absences')}</Text>
            <Text
              style={[
                styles.statValue,
                { color: child.absenceCountThisMonth > 0 ? theme.colors.danger : theme.colors.success },
              ]}
            >
              {child.absenceCountThisMonth}
            </Text>
          </Card>
        </View>

        <Card>
          <Text style={[styles.statLabel, textDir(isRTL)]}>{t('overview.balance')}</Text>
          <View style={[rowDir(isRTL), styles.balanceRow]}>
            <Text
              style={[
                styles.balanceValue,
                {
                  color:
                    child.outstandingBalance > 0 ? theme.colors.danger : theme.colors.success,
                },
              ]}
            >
              {formatMoney(child.outstandingBalance)}
            </Text>
          </View>
        </Card>

        <Card>
          <SectionTitle>{t('overview.assignments')}</SectionTitle>
          {child.upcomingAssignments.length === 0 ? (
            <Text style={[styles.emptyInline, textDir(isRTL)]}>{t('overview.noAssignments')}</Text>
          ) : (
            <View style={styles.listStack}>
              {child.upcomingAssignments.map((assignment) => (
                <AssignmentRow
                  key={assignment.id}
                  assignment={assignment}
                  locale={locale}
                  isRTL={isRTL}
                  title={t('overview.dueOn')}
                  scoreLabel={t('overview.score')}
                  labels={statusLabel}
                  tones={statusTone}
                />
              ))}
            </View>
          )}
        </Card>

        <Card>
          <SectionTitle>{t('overview.grades')}</SectionTitle>
          {child.recentGrades.length === 0 ? (
            <Text style={[styles.emptyInline, textDir(isRTL)]}>{t('overview.noGrades')}</Text>
          ) : (
            <View style={styles.listStack}>
              {child.recentGrades.map((grade) => (
                <GradeRow key={grade.id} grade={grade} locale={locale} isRTL={isRTL} />
              ))}
            </View>
          )}
        </Card>
          </React.Fragment>
        )}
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
            refreshing={summary.refreshing}
            onRefresh={() => void summary.refresh()}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary, theme.colors.accent]}
          />
        }
      >
        <ScreenHeader title={t('overview.title')} />
        {renderBody()}
      </ScrollView>
    </Screen>
  );
}

// ------------------------------------------------------------- row pieces

const QUICK_ACTIONS: Array<{
  key: 'fees' | 'absences' | 'appointments';
  icon: 'credit-card' | 'calendar' | 'users';
}> = [
  { key: 'fees', icon: 'credit-card' },
  { key: 'absences', icon: 'calendar' },
  { key: 'appointments', icon: 'users' },
];

function QuickActions({
  onOpenFees,
  onOpenAbsences,
  onOpenAppointments,
}: {
  onOpenFees: () => void;
  onOpenAbsences: () => void;
  onOpenAppointments: () => void;
}) {
  const { t, isRTL } = useT();
  const onPress: Record<(typeof QUICK_ACTIONS)[number]['key'], () => void> = {
    fees: onOpenFees,
    absences: onOpenAbsences,
    appointments: onOpenAppointments,
  };
  return (
    <View>
      <SectionTitle>{t('overview.quickActions')}</SectionTitle>
      <View style={[rowDir(isRTL), styles.quickRow]}>
        {QUICK_ACTIONS.map((action) => (
          <Pressable
            key={action.key}
            onPress={onPress[action.key]}
            accessibilityRole="button"
            accessibilityLabel={t(`quickActions.${action.key}`)}
            style={({ pressed }) => [
              styles.quickCard,
              { opacity: pressed ? 0.82 : 1 },
            ]}
          >
            <View style={styles.quickIcon}>
              <Feather name={action.icon} size={20} color={theme.colors.primary} />
            </View>
            <Text numberOfLines={1} style={[styles.quickTitle, textDir(isRTL)]}>
              {t(`quickActions.${action.key}`)}
            </Text>
            <Text numberOfLines={2} style={[styles.quickHint, textDir(isRTL)]}>
              {t(`quickActions.${action.key}Hint`)}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function AssignmentRow({
  assignment,
  locale,
  isRTL,
  title,
  scoreLabel,
  labels,
  tones,
}: {
  assignment: UpcomingAssignment;
  locale: 'en' | 'ar';
  isRTL: boolean;
  title: string;
  scoreLabel: string;
  labels: Record<AssignmentStatus, string>;
  tones: Record<AssignmentStatus, PillTone>;
}) {
  const status = assignmentStatus(assignment.mySubmission);
  const subject = localizedText(assignment.subject?.name, assignment.subject?.nameAr, locale);
  const due = formatDate(assignment.dueDate, locale);
  const score = assignment.mySubmission?.score;

  return (
    <View style={[styles.listRow, rowDir(isRTL)]}>
      <View style={styles.itemIcon}>
        <Feather name="clipboard" size={16} color={theme.colors.primary} />
      </View>
      <View style={styles.listRowBody}>
        <Text numberOfLines={2} style={[styles.itemTitle, textDir(isRTL)]}>
          {localizedText(assignment.title, assignment.titleAr, locale)}
        </Text>
        <Text numberOfLines={1} style={[styles.itemSub, textDir(isRTL)]}>
          {[subject, `${title} ${due}`.trim()].filter(Boolean).join(' · ')}
        </Text>
        <View style={[rowDir(isRTL), styles.pillRow]}>
          <Pill label={labels[status]} tone={tones[status]} />
          {status === 'graded' && score !== null && score !== undefined ? (
            <Text style={styles.scoreText}>
              {scoreLabel}: {score}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function GradeRow({
  grade,
  locale,
  isRTL,
}: {
  grade: RecentGrade;
  locale: 'en' | 'ar';
  isRTL: boolean;
}) {
  const { t } = useT();
  const key = gradeTypeKey(grade.type);
  const label = key ? t(key) : grade.type;
  const subject = localizedText(grade.subject?.name, grade.subject?.nameAr, locale);
  const percent = percentScore(grade.score, grade.maxScore);
  return (
    <View style={[styles.listRow, rowDir(isRTL)]}>
      <View style={styles.itemIcon}>
        <Feather name="award" size={16} color={theme.colors.accent} />
      </View>
      <View style={styles.listRowBody}>
        <Text numberOfLines={1} style={[styles.itemTitle, textDir(isRTL)]}>
          {subject}
        </Text>
        <Text style={[styles.itemSub, textDir(isRTL)]}>{label}</Text>
      </View>
      <View style={styles.gradeScoreCol}>
        <Text style={styles.gradeScore}>
          {grade.score}/{grade.maxScore}
        </Text>
        {percent !== null ? <Text style={styles.gradePercent}>{percent}%</Text> : null}
      </View>
    </View>
  );
}

function OverviewSkeleton() {
  return (
    <View style={styles.stack}>
      <Skeleton height={18} width="40%" />
      <View style={[styles.chipsRow, { flexDirection: 'row' }]}>
        <Skeleton height={52} width={150} />
        <Skeleton height={52} width={150} />
        <Skeleton height={52} width={150} />
      </View>
      <View style={[styles.statsRow, { flexDirection: 'row' }]}>
        <Card style={styles.statCard}>
          <Skeleton height={14} width="70%" />
          <Skeleton height={30} width="45%" />
          <Skeleton height={8} width="100%" />
        </Card>
        <Card style={styles.statCard}>
          <Skeleton height={14} width="70%" />
          <Skeleton height={30} width="35%" />
        </Card>
      </View>
      <Card>
        <Skeleton height={18} width="50%" />
        <View style={styles.listStack}>
          <Skeleton height={56} width="100%" />
          <Skeleton height={56} width="100%" />
        </View>
      </Card>
      <Card>
        <Skeleton height={18} width="50%" />
        <View style={styles.listStack}>
          <Skeleton height={56} width="100%" />
        </View>
      </Card>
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
  chipsRow: {
    gap: theme.spacing.sm,
    paddingRight: theme.spacing.lg,
  },
  quickRow: {
    gap: theme.spacing.md,
  },
  quickCard: {
    flex: 1,
    backgroundColor: theme.colors.paper,
    borderRadius: theme.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
    gap: theme.spacing.xs,
    minHeight: 96,
    ...theme.shadow,
  },
  quickIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.xs,
  },
  quickTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  quickHint: {
    fontSize: 11,
    fontWeight: '500',
    color: theme.colors.muted,
    lineHeight: 15,
  },
  statsRow: {
    gap: theme.spacing.md,
  },
  statCard: {
    flex: 1,
    gap: theme.spacing.sm,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  statValue: {
    fontSize: 26,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  statMuted: {
    fontSize: 15,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  balanceRow: {
    alignItems: 'flex-end',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
  balanceValue: {
    fontSize: 28,
    fontWeight: '800',
  },
  balanceCurrency: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.muted,
    marginBottom: 6,
  },
  listStack: {
    gap: theme.spacing.md,
    marginTop: theme.spacing.xs,
  },
  listRow: {
    gap: theme.spacing.md,
    alignItems: 'flex-start',
  },
  itemIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: theme.colors.mist,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listRowBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.ink,
    lineHeight: 20,
  },
  itemSub: {
    fontSize: 12,
    color: theme.colors.muted,
    lineHeight: 17,
  },
  pillRow: {
    gap: theme.spacing.sm,
    alignItems: 'center',
    marginTop: theme.spacing.xs,
  },
  scoreText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.success,
  },
  gradeScoreCol: {
    alignItems: 'flex-end',
    minWidth: 74,
  },
  gradeScore: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  gradePercent: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.muted,
    marginTop: 2,
  },
  emptyInline: {
    fontSize: 13,
    color: theme.colors.muted,
    paddingVertical: theme.spacing.md,
  },
});

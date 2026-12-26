/**
 * Overview (home tab): student identity header (localized name + studentNo +
 * class chip), attendance-rate bar (null → "no data"), the "My absences"
 * quick-action card, upcoming assignments (subject, due date, max score,
 * submission status + score when graded) and recent grades (type, subject,
 * score/maxScore fraction). Loading skeletons, error retry, empty states and
 * pull-to-refresh are all wired to the shared portal summary resource.
 */
import React from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect, useRouter } from 'expo-router';
import { useT } from '@/i18n';
import { useSummaryContext } from '@/lib/app-providers';
import { useAuth } from '@/lib/auth-context';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import {
  assignmentStatus,
  attendancePercent,
  formatDate,
  gradeTypeKey,
  initialsOf,
  localizedText,
  percentScore,
  type AssignmentStatus,
} from '@/lib/summary-utils';
import type { RecentGrade, UpcomingAssignment } from '@/lib/types';
import {
  Avatar,
  Card,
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

  // M4/N2: end the session on every screen — a dead session goes back to
  // sign-in instead of staying open with errors. The guards sit below the
  // last hook of the screen, never above one.
  const { status } = useAuth();
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;

  const student = summary.data?.student ?? null;
  const classRoom = summary.data?.classRoom ?? null;
  const attendance = attendancePercent(summary.data?.attendanceRate);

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
    if (!student) {
      return (
        <View style={styles.stack}>
          <EmptyState
            icon="user"
            title={t('overview.noStudentProfile')}
            hint={t('overview.noStudentProfileHint')}
          />
        </View>
      );
    }

    const assignments = summary.data?.upcomingAssignments ?? [];
    const grades = summary.data?.recentGrades ?? [];

    return (
      <View style={styles.stack}>
        {summary.stale && summary.data ? <StaleNotice /> : null}
        <Card style={styles.identityCard}>
          <View style={[rowDir(isRTL), styles.identityRow]}>
            <Avatar initials={initialsOf(localizedText(student.fullName, student.fullNameAr, locale))} size={52} />
            <View style={styles.identityBody}>
              <Text numberOfLines={2} style={[styles.identityName, textDir(isRTL)]}>
                {localizedText(student.fullName, student.fullNameAr, locale)}
              </Text>
              <Text style={[styles.identityNo, textDir(isRTL)]}>{student.studentNo}</Text>
              {classRoom && classRoom.name ? (
                <View style={[rowDir(isRTL), styles.classRow]}>
                  <Pill
                    label={localizedText(classRoom.name, classRoom.nameAr, locale)}
                    tone="info"
                  />
                </View>
              ) : null}
            </View>
          </View>
        </Card>

        <Card style={styles.attendanceCard}>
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

        <View>
          <SectionTitle>{t('overview.quickActions')}</SectionTitle>
          <View style={styles.quickStack}>
            <QuickActionCard
              icon="calendar"
              title={t('quickActions.absences')}
              hint={t('quickActions.absencesHint')}
              onPress={() => router.push('/absences')}
              accessibilityLabel={t('quickActions.absences')}
              isRTL={isRTL}
            />
            <QuickActionCard
              icon="clipboard"
              title={t('quickActions.homework')}
              hint={t('quickActions.homeworkHint')}
              onPress={() => router.push('/homework')}
              accessibilityLabel={t('quickActions.homework')}
              isRTL={isRTL}
            />
            <QuickActionCard
              icon="book-open"
              title={t('quickActions.courses')}
              hint={t('quickActions.coursesHint')}
              onPress={() => router.push('/courses')}
              accessibilityLabel={t('quickActions.courses')}
              isRTL={isRTL}
            />
            <QuickActionCard
              icon="file-text"
              title={t('quickActions.exams')}
              hint={t('quickActions.examsHint')}
              onPress={() => router.push('/exams')}
              accessibilityLabel={t('quickActions.exams')}
              isRTL={isRTL}
            />
            <QuickActionCard
              icon="bar-chart-2"
              title={t('quickActions.reportCards')}
              hint={t('quickActions.reportCardsHint')}
              onPress={() => router.push('/report-cards')}
              accessibilityLabel={t('quickActions.reportCards')}
              isRTL={isRTL}
            />
          </View>
        </View>

        <Card>
          <SectionTitle>{t('overview.assignments')}</SectionTitle>
          {assignments.length === 0 ? (
            <Text style={[styles.emptyInline, textDir(isRTL)]}>{t('overview.noAssignments')}</Text>
          ) : (
            <View style={styles.listStack}>
              {assignments.map((assignment) => (
                <AssignmentRow
                  key={assignment.id}
                  assignment={assignment}
                  locale={locale}
                  isRTL={isRTL}
                  title={t('overview.dueOn')}
                  maxScoreLabel={t('overview.maxScore')}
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
          {grades.length === 0 ? (
            <Text style={[styles.emptyInline, textDir(isRTL)]}>{t('overview.noGrades')}</Text>
          ) : (
            <View style={styles.listStack}>
              {grades.map((grade) => (
                <GradeRow key={grade.id} grade={grade} locale={locale} isRTL={isRTL} />
              ))}
            </View>
          )}
        </Card>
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

/** Overview quick-action card (absences / homework / courses / exams / report cards). */
function QuickActionCard({
  icon,
  title,
  hint,
  onPress,
  accessibilityLabel,
  isRTL,
}: {
  icon: 'calendar' | 'clipboard' | 'book-open' | 'file-text' | 'bar-chart-2';
  title: string;
  hint: string;
  onPress: () => void;
  accessibilityLabel: string;
  isRTL: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        rowDir(isRTL),
        styles.quickCard,
        { opacity: pressed ? 0.82 : 1 },
      ]}
    >
      <View style={styles.quickIcon}>
        <Feather name={icon} size={20} color={theme.colors.primary} />
      </View>
      <View style={styles.quickBody}>
        <Text numberOfLines={1} style={[styles.quickTitle, textDir(isRTL)]}>
          {title}
        </Text>
        <Text numberOfLines={2} style={[styles.quickHint, textDir(isRTL)]}>
          {hint}
        </Text>
      </View>
      <Feather name={isRTL ? 'chevron-left' : 'chevron-right'} size={18} color={theme.colors.muted} />
    </Pressable>
  );
}

function AssignmentRow({
  assignment,
  locale,
  isRTL,
  title,
  maxScoreLabel,
  scoreLabel,
  labels,
  tones,
}: {
  assignment: UpcomingAssignment;
  locale: 'en' | 'ar';
  isRTL: boolean;
  title: string;
  maxScoreLabel: string;
  scoreLabel: string;
  labels: Record<AssignmentStatus, string>;
  tones: Record<AssignmentStatus, PillTone>;
}) {
  const status = assignmentStatus(assignment.mySubmission);
  const subject = localizedText(assignment.subject?.name, assignment.subject?.nameAr, locale);
  const due = formatDate(assignment.dueDate, locale);
  const score = assignment.mySubmission?.score;

  const metaParts = [
    subject,
    `${title} ${due}`.trim(),
    `${maxScoreLabel} ${assignment.maxScore}`,
  ].filter((part) => part.trim().length > 0);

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
          {metaParts.join(' · ')}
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
  const label = key ? t(key) : grade.type || '—';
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
      <Card>
        <View style={{ flexDirection: 'row', gap: theme.spacing.md, alignItems: 'center' }}>
          <Skeleton height={52} width={52} radius={26} />
          <View style={styles.skeletonBody}>
            <Skeleton height={18} width="60%" />
            <Skeleton height={12} width="35%" />
          </View>
        </View>
      </Card>
      <Card style={styles.attendanceCard}>
        <Skeleton height={14} width="70%" />
        <Skeleton height={30} width="45%" />
        <Skeleton height={8} width="100%" />
      </Card>
      <Skeleton height={88} width="100%" radius={theme.radius.card} />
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
  identityCard: {
    paddingVertical: theme.spacing.md,
  },
  identityRow: {
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  identityBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  identityName: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.ink,
    lineHeight: 22,
  },
  identityNo: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  classRow: {
    marginTop: theme.spacing.xs,
  },
  attendanceCard: {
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
  quickStack: {
    gap: theme.spacing.md,
  },
  quickCard: {
    alignItems: 'center',
    backgroundColor: theme.colors.paper,
    borderRadius: theme.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
    gap: theme.spacing.md,
    minHeight: 76,
    ...theme.shadow,
  },
  quickIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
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
  skeletonBody: {
    flex: 1,
    minWidth: 0,
    gap: theme.spacing.sm,
  },
});

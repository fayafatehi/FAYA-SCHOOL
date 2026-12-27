/**
 * Absences (stack screen): monthly attendance aggregates + recent records for
 * the child selected on the Overview tab.
 * GET /api/v1/portal/absences?studentId=…&months=1|3|6|12 (default 3).
 * Months selector chips, stacked per-month bars, rate ("no data" when null),
 * recent record rows with status/approval chips. Pull-to-refresh everywhere.
 */
import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useT } from '@/i18n';
import { useChildSelection, useSummaryContext } from '@/lib/app-providers';
import { useAbsences } from '@/lib/use-summary';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { formatDateTime, initialsOf, localizedText } from '@/lib/summary-utils';
import {
  approvalStatusKey,
  approvalStatusTone,
  attendanceStatusKey,
  attendanceStatusTone,
  monthLabel,
  monthRateDisplay,
  monthTotal,
  orderedMonthly,
} from '@/lib/absences-utils';
import type { AbsenceMonth } from '@/lib/types';
import {
  BackHeader,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  StaleNotice,
  Pill,
  Screen,
  SectionTitle,
  Skeleton,
} from '@/components/ui';
import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth-context';
import { theme } from '@/theme';

const MONTH_OPTIONS = [1, 3, 6, 12] as const;

const BAR_COLORS = {
  present: theme.colors.primary, // teal
  late: theme.colors.accent, // saffron
  absent: theme.colors.danger,
  excused: theme.colors.muted,
} as const;

export default function AbsencesScreen() {
  const { t, locale, isRTL } = useT();
  const summary = useSummaryContext();
  const childSelection = useChildSelection();
  const [months, setMonths] = useState<number>(3);
  const absences = useAbsences(childSelection.selectedStudentId, months);
  const { status } = useAuth();
  // M4: end the session on every screen — a dead session goes back to
  // sign-in instead of staying open with errors (same guards as the student app).
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notParent') return <Redirect href="/not-parent" />;


  const children = summary.data?.children ?? [];

  const renderBody = () => {
    if (summary.loading && !summary.data) {
      return <AbsencesSkeleton />;
    }
    if (summary.error && !summary.data) {
      return (
        <ErrorState
          message={apiErrorText(summary.error, t)}
          onRetry={() => void summary.refresh()}
        />
      );
    }
    if (children.length === 0) {
      return (
        <EmptyState icon="users" title={t('overview.noChildren')} hint={t('overview.noChildrenHint')} />
      );
    }

    return (
      <View style={styles.stack}>
        {summary.stale && summary.data ? <StaleNotice /> : null}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.chipsRow, rowDir(isRTL)]}
        >
          {children.map((entry, index) => (
            <Chip
              key={entry.studentId}
              label={localizedText(entry.fullName, entry.fullNameAr, locale)}
              sublabel={entry.studentNo}
              selected={index === childSelection.selectedIndex}
              onPress={() => childSelection.setSelectedIndex(index)}
              initials={initialsOf(localizedText(entry.fullName, entry.fullNameAr, locale))}
            />
          ))}
        </ScrollView>

        <View>
          <SectionTitle>{t('absences.period')}</SectionTitle>
          <View style={[rowDir(isRTL), styles.monthsRow]}>
            {MONTH_OPTIONS.map((option) => (
              <Pressable
                key={option}
                onPress={() => setMonths(option)}
                accessibilityRole="button"
                accessibilityLabel={t(`absences.months.${option}`)}
                accessibilityState={{ selected: months === option }}
                style={({ pressed }) => [
                  styles.monthChip,
                  months === option && styles.monthChipSelected,
                  { opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Text
                  style={[styles.monthChipText, months === option && styles.monthChipTextSelected]}
                >
                  {t(`absences.months.${option}`)}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {renderAbsences()}
      </View>
    );
  };

  const renderAbsences = () => {
    if (absences.loading && !absences.data) {
      return <AbsencesSkeleton />;
    }
    if (absences.error && !absences.data) {
      return (
        <ErrorState
          message={apiErrorText(absences.error, t)}
          onRetry={() => void absences.refresh()}
        />
      );
    }
    const data = absences.data;
    if (!data) return null;
    const monthly = orderedMonthly(data.monthly);
    const records = data.records;
    const hasAnyRecord =
      records.length > 0 || monthly.some((bucket) => monthTotal(bucket) > 0);

    return (
      <View style={styles.sectionStack}>
        {absences.stale ? <StaleNotice /> : null}
        <Card>
          {/* Legend (shared by all monthly bars) */}
          <View style={[rowDir(isRTL), styles.legendRow]}>
            {(
              [
                ['present', 'absences.status.PRESENT'],
                ['late', 'absences.status.LATE'],
                ['absent', 'absences.status.ABSENT'],
                ['excused', 'absences.status.EXCUSED'],
              ] as const
            ).map(([key, labelKey]) => (
              <View key={key} style={[rowDir(isRTL), styles.legendItem]}>
                <View style={[styles.legendDot, { backgroundColor: BAR_COLORS[key] }]} />
                <Text style={styles.legendText}>{t(labelKey)}</Text>
              </View>
            ))}
          </View>

          {monthly.length === 0 ? (
            <Text style={[styles.emptyInline, textDir(isRTL)]}>{t('absences.rateNoData')}</Text>
          ) : (
            <View style={styles.barsStack}>
              {monthly.map((bucket) => (
                <MonthBar key={bucket.month} bucket={bucket} locale={locale} isRTL={isRTL} />
              ))}
            </View>
          )}
        </Card>

        <Card>
          <SectionTitle>{t('absences.records')}</SectionTitle>
          {!hasAnyRecord && records.length === 0 ? (
            <EmptyState
              icon="calendar"
              title={t('absences.noRecords')}
              hint={t('absences.noRecordsHint')}
            />
          ) : records.length === 0 ? (
            <Text style={[styles.emptyInline, textDir(isRTL)]}>{t('absences.noRecords')}</Text>
          ) : (
            <View style={styles.listStack}>
              {records.map((record, index) => (
                <RecordRow
                  // Records have no id in the payload; date+status+session ordering is unique enough.
                  key={`${record.date ?? 'none'}-${record.status}-${index}`}
                  record={record}
                  locale={locale}
                  isRTL={isRTL}
                />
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
            refreshing={absences.refreshing}
            onRefresh={() => void absences.refresh()}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary, theme.colors.accent]}
          />
        }
      >
        <BackHeader title={t('absences.title')} />
        {renderBody()}
      </ScrollView>
    </Screen>
  );
}

// ------------------------------------------------------------- row pieces

function MonthBar({ bucket, locale, isRTL }: { bucket: AbsenceMonth; locale: 'en' | 'ar'; isRTL: boolean }) {
  const { t } = useT();
  const total = monthTotal(bucket);
  const rate = monthRateDisplay(bucket.rate);
  const segment = (count: number, color: string) => ({
    flex: total > 0 ? Math.max(count, 0) : 0,
    height: 10,
    backgroundColor: color,
  });

  return (
    <View style={styles.barRow}>
      <Text style={styles.barLabel}>{monthLabel(bucket.month, locale)}</Text>
      <View style={styles.barTrack}>
        {total > 0 ? (
          <View style={[rowDir(isRTL), styles.barSegments]}>
            {bucket.present > 0 ? (
              <View style={segment(bucket.present, BAR_COLORS.present)} />
            ) : null}
            {bucket.late > 0 ? <View style={segment(bucket.late, BAR_COLORS.late)} /> : null}
            {bucket.absent > 0 ? (
              <View style={segment(bucket.absent, BAR_COLORS.absent)} />
            ) : null}
            {bucket.excused > 0 ? (
              <View style={segment(bucket.excused, BAR_COLORS.excused)} />
            ) : null}
          </View>
        ) : (
          <View style={styles.barEmpty} />
        )}
      </View>
      <Text style={[styles.barRate, rate === null && styles.barRateMuted]}>
        {rate === null ? t('absences.rateNoData') : `${rate}%`}
      </Text>
    </View>
  );
}

function RecordRow({
  record,
  locale,
  isRTL,
}: {
  record: {
    date: string | null;
    status: string;
    minutesLate: number | null;
    absenceReason: string | null;
    approvalStatus: string | null;
  };
  locale: 'en' | 'ar';
  isRTL: boolean;
}) {
  const { t } = useT();
  const statusKey = attendanceStatusKey(record.status);
  const statusLabel = statusKey ? t(statusKey) : record.status || '—';
  const approvalKey = approvalStatusKey(record.approvalStatus);

  return (
    <View style={styles.recordRow}>
      <View style={[rowDir(isRTL), styles.recordTopRow]}>
        <Text style={[styles.recordDate, textDir(isRTL)]}>
          {formatDateTime(record.date, locale)}
        </Text>
        <Pill label={statusLabel} tone={attendanceStatusTone(record.status)} />
      </View>
      {record.status === 'LATE' && record.minutesLate !== null && record.minutesLate > 0 ? (
        <Text style={[styles.recordDetail, textDir(isRTL)]}>
          {t('absences.minutesLate', { minutes: record.minutesLate })}
        </Text>
      ) : null}
      {record.absenceReason ? (
        <Text style={[styles.recordDetail, textDir(isRTL)]}>
          {t('absences.reasonLabel')}: {record.absenceReason}
        </Text>
      ) : null}
      {approvalKey ? (
        <View style={[rowDir(isRTL), styles.approvalRow]}>
          <Pill label={t(approvalKey)} tone={approvalStatusTone(record.approvalStatus)} />
        </View>
      ) : null}
    </View>
  );
}

function AbsencesSkeleton() {
  return (
    <View style={styles.stack}>
      <View style={[styles.chipsRow, { flexDirection: 'row' }]}>
        <Skeleton height={52} width={150} />
        <Skeleton height={52} width={150} />
      </View>
      <View style={[styles.monthsRow, { flexDirection: 'row' }]}>
        <Skeleton height={44} width={80} radius={theme.radius.pill} />
        <Skeleton height={44} width={80} radius={theme.radius.pill} />
        <Skeleton height={44} width={80} radius={theme.radius.pill} />
      </View>
      <Card>
        <Skeleton height={18} width="45%" />
        <View style={styles.barsStack}>
          <Skeleton height={16} width="100%" />
          <Skeleton height={16} width="100%" />
          <Skeleton height={16} width="100%" />
        </View>
      </Card>
      <Card>
        <Skeleton height={18} width="40%" />
        <View style={styles.listStack}>
          <Skeleton height={72} width="100%" radius={theme.radius.control} />
          <Skeleton height={72} width="100%" radius={theme.radius.control} />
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
  sectionStack: {
    gap: theme.spacing.lg,
  },
  chipsRow: {
    gap: theme.spacing.sm,
    paddingRight: theme.spacing.lg,
  },
  monthsRow: {
    gap: theme.spacing.sm,
    flexWrap: 'wrap',
  },
  monthChip: {
    minHeight: theme.controlHeight,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthChipSelected: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  monthChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  monthChipTextSelected: {
    color: '#FFFFFF',
  },
  legendRow: {
    flexWrap: 'wrap',
    gap: theme.spacing.md,
    marginTop: theme.spacing.xs,
    marginBottom: theme.spacing.md,
  },
  legendItem: {
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  barsStack: {
    gap: theme.spacing.md,
  },
  barRow: {
    gap: theme.spacing.xs,
  },
  barLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  barTrack: {
    height: 10,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.mist,
    overflow: 'hidden',
  },
  barSegments: {
    height: '100%',
    width: '100%',
  },
  barEmpty: {
    height: '100%',
  },
  barRate: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.success,
  },
  barRateMuted: {
    color: theme.colors.muted,
  },
  listStack: {
    gap: theme.spacing.lg,
    marginTop: theme.spacing.xs,
  },
  recordRow: {
    gap: theme.spacing.xs,
    paddingBottom: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.border,
  },
  recordTopRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  recordDate: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  recordDetail: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  approvalRow: {
    marginTop: theme.spacing.xs,
  },
  emptyInline: {
    fontSize: 13,
    color: theme.colors.muted,
    paddingVertical: theme.spacing.md,
  },
});

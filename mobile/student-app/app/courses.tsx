/**
 * Courses (stack screen, STUDENT scope): published course cards for the
 * student's class plus school-wide courses (GET /api/v1/courses — the backend
 * scopes the list server-side). Rows: subject, class, teacher, lesson count.
 * Tapping opens the course detail with the lessons list + progress bar.
 */
import React from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect, useRouter } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { useCourses } from '@/lib/use-summary';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { localizedText } from '@/lib/summary-utils';
import type { CourseSummary } from '@/lib/types';
import {
  Card,
  EmptyState,
  ErrorState,
  StaleNotice,
  Screen,
  ScreenHeader,
  Skeleton,
} from '@/components/ui';
import { theme } from '@/theme';

export default function CoursesScreen() {
  const { t, locale, isRTL } = useT();
  const router = useRouter();
  const { status } = useAuth();
  const courses = useCourses();

  if (status === 'booting' || status === 'bootError') return null;
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;

  const items = courses.data ?? [];
  const isEmpty = items.length === 0;

  return (
    <Screen>
      <ScreenHeader title={t('courses.title')} />
      {courses.loading && isEmpty ? (
        <View style={styles.listContent}>
          <Skeleton height={104} width="100%" radius={theme.radius.card} />
          <Skeleton height={104} width="100%" radius={theme.radius.card} />
          <Skeleton height={104} width="100%" radius={theme.radius.card} />
        </View>
      ) : courses.error && isEmpty ? (
        <ErrorState message={apiErrorText(courses.error, t)} onRetry={() => void courses.refresh()} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={courses.stale ? <StaleNotice /> : undefined}
          refreshControl={
            <RefreshControl
              refreshing={courses.refreshing}
              onRefresh={() => void courses.refresh()}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary, theme.colors.accent]}
            />
          }
          renderItem={({ item }) => (
            <CourseCard
              course={item}
              locale={locale}
              isRTL={isRTL}
              lessonsLabel={t('courses.lessonsCount', { count: item.lessonCount })}
              teacherLabel={t('courses.teacher')}
              onPress={() => router.push(`/courses/${item.id}`)}
            />
          )}
          ListEmptyComponent={
            <EmptyState
              icon="book-open"
              title={t('courses.empty')}
              hint={t('courses.emptyHint')}
            />
          }
        />
      )}
    </Screen>
  );
}

// ------------------------------------------------------------- row pieces

function CourseCard({
  course,
  locale,
  isRTL,
  lessonsLabel,
  teacherLabel,
  onPress,
}: {
  course: CourseSummary;
  locale: 'en' | 'ar';
  isRTL: boolean;
  lessonsLabel: string;
  teacherLabel: string;
  onPress: () => void;
}) {
  const subject = localizedText(course.subject?.name, course.subject?.nameAr, locale);
  const className = localizedText(course.classRoom?.name, course.classRoom?.nameAr, locale);

  const metaParts = [subject, className].filter((part) => part.trim().length > 0);

  return (
    <Card style={styles.rowCard}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={localizedText(course.title, course.titleAr, locale)}
        style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }]}
      >
        <View style={[rowDir(isRTL), styles.rowInner]}>
          <View style={styles.rowIcon}>
            <Feather name="book-open" size={18} color={theme.colors.primary} />
          </View>
          <View style={styles.rowBody}>
            <Text numberOfLines={2} style={[styles.rowTitle, textDir(isRTL)]}>
              {localizedText(course.title, course.titleAr, locale)}
            </Text>
            {metaParts.length > 0 ? (
              <Text numberOfLines={1} style={[styles.rowMeta, textDir(isRTL)]}>
                {metaParts.join(' · ')}
              </Text>
            ) : null}
            <View style={[rowDir(isRTL), styles.chipRow]}>
              <View style={[rowDir(isRTL), styles.chip]}>
                <Feather name="layers" size={12} color={theme.colors.primary} />
                <Text style={[styles.chipText, textDir(isRTL)]}>{lessonsLabel}</Text>
              </View>
              {course.teacherName ? (
                <Text numberOfLines={1} style={[styles.teacherText, textDir(isRTL)]}>
                  {teacherLabel}: {course.teacherName}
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
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.ink,
    lineHeight: 20,
  },
  rowMeta: {
    fontSize: 12,
    color: theme.colors.muted,
    lineHeight: 17,
  },
  chipRow: {
    gap: theme.spacing.sm,
    alignItems: 'center',
    marginTop: theme.spacing.xs,
    flexWrap: 'wrap',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.mist,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm + 2,
    paddingVertical: 3,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  teacherText: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.muted,
    flexShrink: 1,
  },
});

/**
 * Course detail (stack screen, STUDENT scope): header card (title, subject,
 * class, teacher), overall progress bar computed from the lesson completion
 * flags shipped by GET /api/v1/courses/{id} (STUDENT sessions), and the
 * lessons list in orderIndex order (checkmark per completed lesson).
 * Tapping a lesson opens the lesson view. The detail re-fetches on focus so
 * toggling completion inside a lesson is reflected in the progress bar
 * immediately after navigating back.
 */
import React, { useCallback, useRef } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { useCourseDetail } from '@/lib/use-summary';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { localizedText } from '@/lib/summary-utils';
import { completedLessonCount, courseProgressRatio, orderedLessons } from '@/lib/course-utils';
import type { LessonItem } from '@/lib/types';
import {
  BackHeader,
  Card,
  EmptyState,
  ErrorState,
  StaleNotice,
  Pill,
  ProgressBar,
  Screen,
  SectionTitle,
  Skeleton,
} from '@/components/ui';
import { theme } from '@/theme';

export default function CourseDetailScreen() {
  const { t, locale, isRTL } = useT();
  const { status } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : (params.id ?? '');
  const detail = useCourseDetail(id);

  // Progress updates happen in the lesson screen; refresh when the detail
  // regains focus so the bar is always current (cheap single GET). The ref
  // keeps the latest resource state without re-subscribing on every render,
  // and the data guard avoids clobbering the very first load with a spinner.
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

  const course = detail.data;
  const lessons = orderedLessons(course?.lessons);
  const done = completedLessonCount(lessons);
  const ratio = courseProgressRatio(course);
  const percent = ratio === null ? null : Math.round(ratio * 100);

  const renderBody = () => {
    if (detail.loading && !course) {
      return <DetailSkeleton />;
    }
    if (detail.error && !course) {
      return <ErrorState message={apiErrorText(detail.error, t)} onRetry={() => void detail.refresh()} />;
    }
    if (!course) {
      return <EmptyState icon="book-open" title={t('courses.notFound')} />;
    }

    const subject = localizedText(course.subject?.name, course.subject?.nameAr, locale);
    const className = localizedText(course.classRoom?.name, course.classRoom?.nameAr, locale);

    return (
      <View style={styles.stack}>
        <Card style={styles.headerCard}>
          <Text style={[styles.title, textDir(isRTL)]}>
            {localizedText(course.title, course.titleAr, locale)}
          </Text>
          {subject ? (
            <View style={styles.subjectRow}>
              <Pill label={subject} tone="info" />
            </View>
          ) : null}
          {className || course.teacherName ? (
            <Text style={[styles.metaText, textDir(isRTL)]}>
              {[className, course.teacherName].filter((part) => part && part.length > 0).join(' · ')}
            </Text>
          ) : null}
          {course.description ? (
            <Text style={[styles.bodyText, textDir(isRTL)]}>{course.description}</Text>
          ) : null}
        </Card>

        {percent !== null ? (
          <Card style={styles.progressCard}>
            <View style={[rowDir(isRTL), styles.progressHeader]}>
              <Text style={[styles.progressLabel, textDir(isRTL)]}>{t('courseDetail.progress')}</Text>
              <Text style={styles.progressPercent}>{percent}%</Text>
            </View>
            <ProgressBar ratio={percent / 100} />
            <Text style={[styles.progressCaption, textDir(isRTL)]}>
              {t('courseDetail.completedCount', { done, total: lessons.length })}
            </Text>
          </Card>
        ) : null}

        <Card>
          <SectionTitle>{t('courseDetail.lessons')}</SectionTitle>
          {lessons.length === 0 ? (
            <Text style={[styles.mutedText, textDir(isRTL)]}>{t('courseDetail.noLessons')}</Text>
          ) : (
            <View style={styles.lessonStack}>
              {lessons.map((lesson, index) => (
                <LessonRow
                  key={lesson.id}
                  lesson={lesson}
                  index={index}
                  locale={locale}
                  isRTL={isRTL}
                  videoLabel={t('lesson.video')}
                  materialLabel={t('lesson.material')}
                  completedLabel={t('lesson.completed')}
                  onPress={() =>
                    router.push({ pathname: `/courses/${course.id}/lesson`, params: { lessonId: lesson.id } })
                  }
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
            refreshing={detail.refreshing}
            onRefresh={() => void detail.refresh()}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary, theme.colors.accent]}
          />
        }
      >
        {detail.stale && detail.data ? <StaleNotice /> : null}
        <BackHeader title={t('courses.title')} />
        {renderBody()}
      </ScrollView>
    </Screen>
  );
}

// ------------------------------------------------------------- row pieces

function LessonRow({
  lesson,
  index,
  locale,
  isRTL,
  videoLabel,
  materialLabel,
  completedLabel,
  onPress,
}: {
  lesson: LessonItem;
  index: number;
  locale: 'en' | 'ar';
  isRTL: boolean;
  videoLabel: string;
  materialLabel: string;
  completedLabel: string;
  onPress: () => void;
}) {
  const completed = lesson.completed === true;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={localizedText(lesson.title, lesson.titleAr, locale)}
      accessibilityState={{ checked: completed }}
      style={({ pressed }) => [rowDir(isRTL), styles.lessonRow, { opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={[styles.lessonIndex, completed && styles.lessonIndexDone]}>
        {completed ? (
          <Feather name="check" size={14} color="#FFFFFF" />
        ) : (
          <Text style={styles.lessonIndexText}>{index + 1}</Text>
        )}
      </View>
      <View style={styles.lessonBody}>
        <Text numberOfLines={2} style={[styles.lessonTitle, textDir(isRTL)]}>
          {localizedText(lesson.title, lesson.titleAr, locale)}
        </Text>
        {lesson.videoUrl || lesson.materialUrl ? (
          <View style={[rowDir(isRTL), styles.lessonMetaRow]}>
            {lesson.videoUrl ? (
              <View style={[rowDir(isRTL), styles.lessonMetaChip]}>
                <Feather name="play-circle" size={11} color={theme.colors.muted} />
                <Text style={styles.lessonMetaText}>{videoLabel}</Text>
              </View>
            ) : null}
            {lesson.materialUrl ? (
              <View style={[rowDir(isRTL), styles.lessonMetaChip]}>
                <Feather name="file-text" size={11} color={theme.colors.muted} />
                <Text style={styles.lessonMetaText}>{materialLabel}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      {completed ? (
        <View style={[rowDir(isRTL), styles.completedChip]}>
          <Text style={styles.completedChipText}>{completedLabel}</Text>
        </View>
      ) : null}
      <Feather name={isRTL ? 'chevron-left' : 'chevron-right'} size={16} color={theme.colors.muted} />
    </Pressable>
  );
}

function DetailSkeleton() {
  return (
    <View style={styles.stack}>
      <Card>
        <Skeleton height={22} width="65%" />
        <Skeleton height={20} width={90} radius={theme.radius.pill} />
        <Skeleton height={14} width="55%" />
      </Card>
      <Card>
        <Skeleton height={14} width="40%" />
        <Skeleton height={8} width="100%" />
      </Card>
      <Card>
        <Skeleton height={16} width="40%" />
        <Skeleton height={56} width="100%" />
        <Skeleton height={56} width="100%" />
        <Skeleton height={56} width="100%" />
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
  headerCard: {
    gap: theme.spacing.sm,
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
  metaText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.muted,
  },
  bodyText: {
    fontSize: 14,
    color: theme.colors.ink,
    lineHeight: 21,
  },
  progressCard: {
    gap: theme.spacing.sm,
  },
  progressHeader: {
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.muted,
  },
  progressPercent: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  progressCaption: {
    fontSize: 11,
    color: theme.colors.muted,
  },
  mutedText: {
    fontSize: 13,
    color: theme.colors.muted,
    paddingVertical: theme.spacing.md,
  },
  lessonStack: {
    gap: theme.spacing.md,
    marginTop: theme.spacing.xs,
  },
  lessonRow: {
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  lessonIndex: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: theme.colors.mist,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lessonIndexDone: {
    backgroundColor: theme.colors.success,
  },
  lessonIndexText: {
    fontSize: 13,
    fontWeight: '800',
    color: theme.colors.muted,
  },
  lessonBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  lessonTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.ink,
    lineHeight: 20,
  },
  lessonMetaRow: {
    gap: theme.spacing.sm,
    flexWrap: 'wrap',
  },
  lessonMetaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  lessonMetaText: {
    fontSize: 11,
    color: theme.colors.muted,
  },
  completedChip: {
    backgroundColor: theme.colors.successSoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm + 2,
    paddingVertical: 3,
  },
  completedChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.success,
  },
});

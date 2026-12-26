/**
 * Lesson view (stack screen, STUDENT scope): lesson content scroll
 * (GET /api/v1/courses/{id} → lessons[]), a video/material section that opens
 * the URLs externally via Linking (no embedded player this batch — opening
 * externally is the real, functional behavior), and the completion toggle
 * (POST /api/v1/lessons/{id}/progress { completed }) with an optimistic update
 * + error rollback. The course progress bar updates live while toggling.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { updateLessonProgress, useCourseDetail } from '@/lib/use-summary';
import { apiErrorText } from '@/lib/errors';
import { rowDir, textDir } from '@/lib/rtl';
import { localizedText } from '@/lib/summary-utils';
import { courseProgressPercent, isHttpUrl, lessonToggleTarget, orderedLessons } from '@/lib/course-utils';
import type { LessonItem } from '@/lib/types';
import {
  BackHeader,
  Card,
  EmptyState,
  ErrorBanner,
  ErrorState,
  PrimaryButton,
  ProgressBar,
  Screen,
  SectionTitle,
  Skeleton,
} from '@/components/ui';
import { theme } from '@/theme';

export default function LessonScreen() {
  const { t, locale, isRTL } = useT();
  const { status } = useAuth();
  const params = useLocalSearchParams<{ id?: string; lessonId?: string }>();
  const courseId = Array.isArray(params.id) ? (params.id[0] ?? '') : (params.id ?? '');
  const lessonId = Array.isArray(params.lessonId)
    ? (params.lessonId[0] ?? '')
    : (params.lessonId ?? '');
  const detail = useCourseDetail(courseId);

  // Local completion state: null until synced from the server row; once the
  // user toggles, server syncs stop clobbering the optimistic value.
  const [localCompleted, setLocalCompleted] = useState<boolean | null>(null);
  const [touched, setTouched] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  const lesson = findLesson(detail.data?.lessons, lessonId);

  useEffect(() => {
    if (!touched && lesson && localCompleted === null) {
      setLocalCompleted(lesson.completed === true);
    }
  }, [lesson, localCompleted, touched]);

  const displayedCompleted = localCompleted ?? (lesson?.completed === true);

  const course = detail.data;
  const lessons = orderedLessons(course?.lessons).map((item) =>
    item.id === lessonId ? { ...item, completed: displayedCompleted } : item,
  );
  const percent = courseProgressPercent(
    lessons.filter((item) => item.completed === true).length,
    lessons.length,
  );

  const toggleCompleted = useCallback(async () => {
    const target = lessonToggleTarget(displayedCompleted);
    setLocalCompleted(target); // optimistic
    setTouched(true);
    setToggleError(null);
    setToggling(true);
    try {
      await updateLessonProgress(lessonId, target);
    } catch {
      setLocalCompleted(!target); // rollback on any failure
      setToggleError(t('lesson.progressError'));
    } finally {
      setToggling(false);
    }
  }, [displayedCompleted, lessonId, t]);

  const openExternal = useCallback(async (url: string) => {
    setOpenError(null);
    try {
      await Linking.openURL(url);
    } catch {
      setOpenError(t('common.error.generic'));
    }
  }, [t]);

  if (status === 'booting' || status === 'bootError') return null;
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;

  const renderBody = () => {
    if (detail.loading && !detail.data) {
      return <LessonSkeleton />;
    }
    if (detail.error && !detail.data) {
      return <ErrorState message={apiErrorText(detail.error, t)} onRetry={() => void detail.refresh()} />;
    }
    if (!lesson) {
      return <EmptyState icon="play-circle" title={t('lesson.notFound')} />;
    }

    const hasVideo = isHttpUrl(lesson.videoUrl);
    const hasMaterial = isHttpUrl(lesson.materialUrl);

    return (
      <View style={styles.stack}>
        {percent !== null ? (
          <Card style={styles.progressCard}>
            <View style={[rowDir(isRTL), styles.progressHeader]}>
              <Text style={[styles.progressLabel, textDir(isRTL)]}>{t('courseDetail.progress')}</Text>
              <Text style={styles.progressPercent}>{percent}%</Text>
            </View>
            <ProgressBar
              ratio={percent / 100}
              color={displayedCompleted ? theme.colors.success : theme.colors.primary}
            />
          </Card>
        ) : null}

        <Card style={styles.toggleCard}>
          <PrimaryButton
            title={displayedCompleted ? t('lesson.completed') : t('lesson.markComplete')}
            onPress={() => void toggleCompleted()}
            loading={toggling}
            variant={displayedCompleted ? 'outline' : 'primary'}
            accessibilityLabel={displayedCompleted ? t('lesson.completed') : t('lesson.markComplete')}
          />
          {displayedCompleted ? (
            <View style={[rowDir(isRTL), styles.completedHintRow]}>
              <Feather name="check-circle" size={14} color={theme.colors.success} />
              <Text style={[styles.completedHint, textDir(isRTL)]}>{t('lesson.completed')}</Text>
            </View>
          ) : null}
          {toggleError ? <ErrorBanner message={toggleError} onClose={() => setToggleError(null)} /> : null}
        </Card>

        {lesson.content ? (
          <Card>
            <SectionTitle>{t('lesson.content')}</SectionTitle>
            <Text style={[styles.bodyText, textDir(isRTL)]}>{lesson.content}</Text>
          </Card>
        ) : null}

        {hasVideo ? (
          <Card>
            <SectionTitle>{t('lesson.video')}</SectionTitle>
            <PrimaryButton
              title={t('lesson.openVideo')}
              onPress={() => void openExternal((lesson.videoUrl ?? '').trim())}
              variant="outline"
              accessibilityLabel={t('lesson.openVideo')}
            />
          </Card>
        ) : null}

        {hasMaterial ? (
          <Card>
            <SectionTitle>{t('lesson.material')}</SectionTitle>
            <PrimaryButton
              title={t('lesson.openMaterial')}
              onPress={() => void openExternal((lesson.materialUrl ?? '').trim())}
              variant="outline"
              accessibilityLabel={t('lesson.openMaterial')}
            />
          </Card>
        ) : null}

        {openError ? <ErrorBanner message={openError} onClose={() => setOpenError(null)} /> : null}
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
        <BackHeader title={lesson ? localizedText(lesson.title, lesson.titleAr, locale) : t('courses.title')} />
        {renderBody()}
      </ScrollView>
    </Screen>
  );
}

function findLesson(lessons: LessonItem[] | null | undefined, lessonId: string): LessonItem | null {
  return (lessons ?? []).find((item) => item.id === lessonId) ?? null;
}

function LessonSkeleton() {
  return (
    <View style={styles.stack}>
      <Card>
        <Skeleton height={14} width="40%" />
        <Skeleton height={8} width="100%" />
      </Card>
      <Card>
        <Skeleton height={44} width="100%" radius={theme.radius.control} />
      </Card>
      <Card>
        <Skeleton height={16} width="40%" />
        <Skeleton height={14} width="90%" />
        <Skeleton height={14} width="80%" />
        <Skeleton height={14} width="85%" />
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
  toggleCard: {
    gap: theme.spacing.sm,
  },
  completedHintRow: {
    alignItems: 'center',
    gap: theme.spacing.xs,
    justifyContent: 'center',
  },
  completedHint: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.success,
  },
  bodyText: {
    fontSize: 14,
    color: theme.colors.ink,
    lineHeight: 22,
  },
});

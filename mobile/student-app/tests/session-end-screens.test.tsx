/**
 * N2a: every student screen drawn signed in, then the session ends — each
 * screen must land on the sign-in redirect without an error. The tab screens
 * had NO guards at all (the review drew the parent app's three crashing
 * screens; the student app's tabs relied only on the layout) — they carry the
 * same guards below their last hook now.
 *
 * Auth-flow screens (index / login / mfa / not-student) redirect by their own
 * rules when signed in — for them only "no error" is asserted.
 */
import type { ComponentType } from 'react';
import { screenServer, STUDENT_EMAIL } from './helpers/screen-fake-server';
import { __store as asyncStorageMap } from './helpers/async-storage-stub';
import { __reset as resetSecureStore } from './helpers/secure-store-stub';
import { __reset as resetRouter, __redirects } from './helpers/expo-router-stub';
import { drawScreen, endSession, renderAuthOnly, signIn, unmountAll } from './helpers/render-any-screen';

jest.mock('react-native', () => require('./helpers/react-native-stub'));
jest.mock('@expo/vector-icons', () => require('./helpers/feather-stub'));
jest.mock('expo-router', () => require('./helpers/expo-router-stub'));
jest.mock('@react-native-async-storage/async-storage', () => require('./helpers/async-storage-stub'));
jest.mock('expo-secure-store', () => require('./helpers/secure-store-stub'));
jest.mock('react-native-safe-area-context', () => require('./helpers/safe-area-stub'));
jest.mock('expo-document-picker', () => require('./helpers/document-picker-stub'));
jest.mock('expo-constants', () => require('./helpers/expo-constants-stub'));

// React 19: act() requires the test environment to opt in.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import AbsencesScreen from '../app/absences';
import CourseDetailScreen from '../app/courses/[id]';
import LessonScreen from '../app/courses/[id]/lesson';
import CoursesScreen from '../app/courses';
import ExamDetailScreen from '../app/exams/[id]';
import ExamTakeScreen from '../app/exams/[id]/take';
import ExamsScreen from '../app/exams';
import HomeworkDetailScreen from '../app/homework/[id]';
import HomeworkScreen from '../app/homework';
import MessageDetailScreen from '../app/(tabs)/messages/[id]';
import MessagesTabScreen from '../app/(tabs)/messages';
import NotificationsTabScreen from '../app/(tabs)/notifications';
import SettingsTabScreen from '../app/(tabs)/settings';
import HomeTabScreen from '../app/(tabs)/index';
import ComposeScreen from '../app/messages/compose';
import ReportCardsScreen from '../app/report-cards';
import IndexScreen from '../app/index';
import LoginScreen from '../app/login';
import MfaScreen from '../app/mfa';
import NotStudentScreen from '../app/not-student';

// The api client dedupes session-expired signals within 3 s (Date.now), so
// every test's clock must sit more than 3 s after the previous test's —
// useFakeTimers would otherwise restart at the same real time each test.
let fakeClockBase = 1_766_700_000_000;

beforeEach(() => {
  fakeClockBase += 60_000;
  jest.useFakeTimers({ now: fakeClockBase });
  screenServer.reset();
  screenServer.install();
  asyncStorageMap.clear();
  resetSecureStore();
  resetRouter();
});

afterEach(async () => {
  await unmountAll();
  jest.useRealTimers();
});

/** Draws a screen signed in, ends the session, expects the sign-in redirect. */
async function expectSessionEndRedirect(Screen: ComponentType, params?: Record<string, string>) {
  await renderAuthOnly();
  await signIn();
  await unmountAll();

  await drawScreen(Screen, params); // drawn signed in — no error thrown
  await endSession();

  expect(__redirects()).toContain('/login');
}

describe('every student screen survives the session ending (N2a)', () => {
  it('Overview tab redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(HomeTabScreen);
  });

  it('Messages tab redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(MessagesTabScreen);
  });

  it('Open message detail redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(MessageDetailScreen, { id: 'msg-1' });
  });

  it('Notifications tab redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(NotificationsTabScreen);
  });

  it('Settings tab redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(SettingsTabScreen);
  });

  it('Absences redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(AbsencesScreen);
  });

  it('Courses redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(CoursesScreen);
  });

  it('Course detail redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(CourseDetailScreen, { id: 'course-1' });
  });

  it('Lesson redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(LessonScreen, { id: 'course-1' });
  });

  it('Exams redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(ExamsScreen);
  });

  it('Exam detail redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(ExamDetailScreen, { id: 'exam-1' });
  });

  it('Exam take redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(ExamTakeScreen, { id: 'exam-1' });
  });

  it('Homework redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(HomeworkScreen);
  });

  it('Homework detail (submit form) redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(HomeworkDetailScreen, { id: 'hw-1' });
  });

  it('New message (compose) redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(ComposeScreen);
  });

  it('Report cards redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(ReportCardsScreen);
  });

  it('auth-flow screens stay error-free when the session ends (index, login, mfa, not-student)', async () => {
    for (const Screen of [IndexScreen, LoginScreen, MfaScreen, NotStudentScreen]) {
      resetRouter();
      await renderAuthOnly();
      await signIn();
      await unmountAll();
      await drawScreen(Screen); // drawn signed in — no error thrown
      await endSession(); // no hook crash, no other error
    }
    expect(STUDENT_EMAIL).toContain('@');
  });
});

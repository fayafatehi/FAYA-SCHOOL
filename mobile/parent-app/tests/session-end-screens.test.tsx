/**
 * N2a: every parent screen drawn signed in, then the session ends — each
 * screen must land on the sign-in redirect WITHOUT the "Rendered fewer hooks
 * than expected" crash the review found on Meetings, New message and Message
 * detail (the guards stood above other hooks there).
 *
 * Auth-flow screens (index / login / mfa / not-parent) redirect by their own
 * rules when signed in — for them only "no error" is asserted.
 */
import type { ComponentType } from 'react';
import { screenServer, PARENT_EMAIL } from './helpers/screen-fake-server';
import { __store as asyncStorageMap } from './helpers/async-storage-stub';
import { __reset as resetSecureStore } from './helpers/secure-store-stub';
import { __reset as resetRouter, __redirects } from './helpers/expo-router-stub';
import {
  drawScreen,
  endSession,
  renderAuthOnly,
  signIn,
  unmountAll,
} from './helpers/render-any-screen';

jest.mock('react-native', () => require('./helpers/react-native-stub'));
jest.mock('@expo/vector-icons', () => require('./helpers/feather-stub'));
jest.mock('expo-router', () => require('./helpers/expo-router-stub'));
jest.mock('@react-native-async-storage/async-storage', () => require('./helpers/async-storage-stub'));
jest.mock('expo-secure-store', () => require('./helpers/secure-store-stub'));
jest.mock('react-native-safe-area-context', () => require('./helpers/safe-area-stub'));
jest.mock('@react-native-community/datetimepicker', () => require('./helpers/datetimepicker-stub'));
jest.mock('expo-constants', () => require('./helpers/expo-constants-stub'));

// React 19: act() requires the test environment to opt in.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import AppointmentsScreen from '../app/appointments';
import AbsencesScreen from '../app/absences';
import FeesScreen from '../app/fees';
import ComposeScreen from '../app/messages/compose';
import MessageDetailScreen from '../app/(tabs)/messages/[id]';
import MessagesTabScreen from '../app/(tabs)/messages';
import NotificationsTabScreen from '../app/(tabs)/notifications';
import SettingsTabScreen from '../app/(tabs)/settings';
import HomeTabScreen from '../app/(tabs)/index';
import IndexScreen from '../app/index';
import LoginScreen from '../app/login';
import MfaScreen from '../app/mfa';
import NotParentScreen from '../app/not-parent';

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

describe('every parent screen survives the session ending (N2a)', () => {
  it('Meetings (appointments) redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(AppointmentsScreen);
  });

  it('New message (compose) redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(ComposeScreen);
  });

  it('Open message detail redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(MessageDetailScreen, { id: 'msg-1' });
  });

  it('Fees redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(FeesScreen);
  });

  it('Absences redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(AbsencesScreen);
  });

  it('Messages tab redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(MessagesTabScreen);
  });

  it('Notifications tab redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(NotificationsTabScreen);
  });

  it('Settings tab redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(SettingsTabScreen);
  });

  it('Overview tab redirects to sign-in with no hook error', async () => {
    await expectSessionEndRedirect(HomeTabScreen);
  });

  it('auth-flow screens stay error-free when the session ends (index, login, mfa, not-parent)', async () => {
    for (const Screen of [IndexScreen, LoginScreen, MfaScreen, NotParentScreen]) {
      resetRouter();
      await renderAuthOnly();
      await signIn();
      await unmountAll();
      await drawScreen(Screen); // drawn signed in — no error thrown
      await endSession(); // no hook crash, no other error
    }
    expect(PARENT_EMAIL).toContain('@');
  });
});

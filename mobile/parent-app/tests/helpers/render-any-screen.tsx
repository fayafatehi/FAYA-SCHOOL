/**
 * Draws ANY parent screen with the REAL providers (i18n, auth, summary,
 * messages, child selection) on react-test-renderer — everything native is
 * replaced by the small stand-ins, the fetch goes to the catch-all server.
 * An auth probe signs the parent in first; a profile fetch against an expired
 * session triggers the same 401 self-heal a real phone would hit.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { I18nProvider } from '@/i18n';
import { AuthProvider, useAuth, type AuthContextValue } from '@/lib/auth-context';
import { ChildSelectionProvider, MessagesProvider, SummaryProvider } from '@/lib/app-providers';
import { fetchProfile } from '@/lib/auth';
import { PARENT_EMAIL, screenServer } from './screen-fake-server';
import { __setParams, __redirects } from './expo-router-stub';

let authProbe: AuthContextValue | null = null;

function AuthProbe(): null {
  authProbe = useAuth();
  return null;
}

/** Every renderer created here, so afterEach can unmount them (cleanup runs). */
const liveRenderers: TestRenderer.ReactTestRenderer[] = [];

function track(renderer: TestRenderer.ReactTestRenderer): TestRenderer.ReactTestRenderer {
  liveRenderers.push(renderer);
  return renderer;
}

export async function unmountAll(): Promise<void> {
  while (liveRenderers.length > 0) {
    const renderer = liveRenderers.pop() as TestRenderer.ReactTestRenderer;
    await act(async () => {
      try {
        renderer.unmount();
      } catch {
        // already unmounted by the test itself
      }
      await Promise.resolve();
    });
  }
}

export async function renderAuthOnly(): Promise<void> {
  await act(async () => {
    track(
      TestRenderer.create(
        <I18nProvider>
          <AuthProvider>
            <AuthProbe />
          </AuthProvider>
        </I18nProvider>,
      ),
    );
    await Promise.resolve();
  });
}

export async function signIn(): Promise<void> {
  await act(async () => {
    await authProbe?.signIn(PARENT_EMAIL, 'correct password');
  });
}

export async function drawScreen(
  Screen: React.ComponentType,
  params?: Record<string, string | string[] | undefined>,
): Promise<TestRenderer.ReactTestRenderer> {
  await AsyncStorage.setItem('faya.locale', 'en'); // stable English labels
  __setParams(params ?? {});
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = track(
      TestRenderer.create(
        <I18nProvider>
          <AuthProvider>
            <SummaryProvider>
              <MessagesProvider>
                <ChildSelectionProvider>
                  <AuthProbe />
                  <Screen />
                </ChildSelectionProvider>
              </MessagesProvider>
            </SummaryProvider>
          </AuthProvider>
        </I18nProvider>,
      ),
    );
    await Promise.resolve();
  });
  await settle();
  return renderer;
}

/** Ends the session exactly like a dying server would: 401 on an authed call. */
export async function endSession(): Promise<void> {
  screenServer.expire();
  await act(async () => {
    try {
      await fetchProfile(); // the server answers 401 UNAUTHENTICATED
    } catch {
      // expected — the api client self-heals (drops the cookie, signals anon)
    }
    await Promise.resolve();
    await Promise.resolve();
  });
}

export function redirects(): string[] {
  return __redirects();
}

export async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

/**
 * Draws the REAL exam take screen (app/exams/[id]/take.tsx) with the REAL
 * providers (i18n, auth) on react-test-renderer, everything native replaced
 * by the small stand-ins. A probe component exposes the auth context so
 * tests can sign in/out exactly like the Settings screen does.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { I18nProvider } from '@/i18n';
import { AuthProvider, useAuth, type AuthContextValue } from '@/lib/auth-context';
import ExamTakeScreen from '../../app/exams/[id]/take';
import { en } from '@/i18n/en';
import { Alert } from './react-native-stub';


/** Stub components render with their name as the host type (a plain string). */
function typeName(node: TestRenderer.ReactTestInstance): string {
  return typeof node.type === 'string' ? node.type : '';
}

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

/** Unmounts everything drawn during the test (screen cleanup effects run). */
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

/** Providers only — to drive signIn/signOut exactly like other screens do. */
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

export async function renderExamScreen(): Promise<TestRenderer.ReactTestRenderer> {
  await AsyncStorage.setItem('faya.locale', 'en'); // stable English labels
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = track(
      TestRenderer.create(
        <I18nProvider>
          <AuthProvider>
            <AuthProbe />
            <ExamTakeScreen />
          </AuthProvider>
        </I18nProvider>,
      ),
    );
    await Promise.resolve();
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  return renderer;
}

export async function signIn(email: string): Promise<void> {
  await act(async () => {
    await authProbe?.signIn(email, 'correct password');
  });
}

export async function signOut(): Promise<void> {
  await act(async () => {
    await authProbe?.signOut();
  });
}

/** Types an answer into the free-text field of the current question. */
export async function typeAnswer(renderer: TestRenderer.ReactTestRenderer, value: string): Promise<void> {
  const input = renderer.root.find((node) => typeName(node) === 'TextInput');
  await act(async () => {
    input.props.onChangeText(value);
    await Promise.resolve();
  });
}

/** Picks an MCQ option by its exact option text. */
export async function chooseOption(
  renderer: TestRenderer.ReactTestRenderer,
  option: string,
): Promise<void> {
  const button = renderer.root.find(
    (node) =>
      typeName(node) === 'Pressable' &&
      node.props.accessibilityRole === 'radio' &&
      renderText(node).includes(option),
  );
  await act(async () => {
    button.props.onPress();
    await Promise.resolve();
  });
}

/** Every Text string rendered under a node. */
export function renderText(node: TestRenderer.ReactTestInstance): string {
  return node.children
    .map((child) => (typeof child === 'string' ? child : renderText(child)))
    .join('');
}

export function findAllText(renderer: TestRenderer.ReactTestRenderer, needle: string): string[] {
  return renderer.root
    .findAll((node) => typeName(node) === 'Text' && renderText(node).includes(needle))
    .map((node) => renderText(node));
}

/** Is the MCQ option currently selected on screen? */
export function optionIsSelected(
  renderer: TestRenderer.ReactTestRenderer,
  option: string,
): boolean {
  const button = renderer.root.findAll(
    (node) =>
      typeName(node) === 'Pressable' &&
      node.props.accessibilityRole === 'radio' &&
      renderText(node) === option,
  );
  return button.length === 1 && (button[0].props.accessibilityState as { selected?: boolean })?.selected === true;
}

/** Presses the hand-in button and confirms the Alert (like a student would). */
export async function pressSubmit(renderer: TestRenderer.ReactTestRenderer): Promise<void> {
  const submitButton = renderer.root.find(
    (node) =>
      typeName(node) === 'Pressable' &&
      node.props.accessibilityLabel === en['examTake.submit'],
  );
  await act(async () => {
    submitButton.props.onPress();
    await Promise.resolve();
  });
  const alert = Alert.calls.at(-1);
  const confirm = alert?.buttons.find((button) => button.text === en['examTake.confirmSubmit']);
  await act(async () => {
    confirm?.onPress?.();
    await Promise.resolve();
  });
}

/** Presses the Next button (flushes the pending save at once). */
export async function pressNext(renderer: TestRenderer.ReactTestRenderer): Promise<void> {
  const button = renderer.root.find(
    (node) =>
      typeName(node) === 'Pressable' &&
      node.props.accessibilityLabel === en['examTake.next'],
  );
  await act(async () => {
    button.props.onPress();
    await Promise.resolve();
  });
}

/** Presses the Previous button (flushes the pending save at once). */
export async function pressPrevious(renderer: TestRenderer.ReactTestRenderer): Promise<void> {
  const button = renderer.root.find(
    (node) =>
      typeName(node) === 'Pressable' &&
      node.props.accessibilityLabel === en['examTake.previous'],
  );
  await act(async () => {
    button.props.onPress();
    await Promise.resolve();
  });
}

export async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

/**
 * Stand-in for react-native in screen tests (N1): the REAL screens and lib
 * files run, only the native shell is replaced. Components render as plain
 * host elements so tests can inspect props (value, onPress, children).
 * Imported ONLY through jest.mock('react-native', ...) — never directly.
 */
import React from 'react';

export type StubProps = { children?: React.ReactNode } & Record<string, unknown>;

/** A react-native component shaped like the real thing, rendering a host node. */
export function makeStubComponent(name: string) {
  const Stub = (props: StubProps) => React.createElement(name, props, props.children ?? null);
  (Stub as { displayName?: string }).displayName = name;
  return Stub;
}

export const ActivityIndicator = makeStubComponent('ActivityIndicator');
export const Pressable = makeStubComponent('Pressable');
export const ScrollView = makeStubComponent('ScrollView');
export const Text = makeStubComponent('Text');
export const TextInput = makeStubComponent('TextInput');
export const View = makeStubComponent('View');

export const StyleSheet = {
  create<T extends Record<string, unknown>>(styles: T): T {
    return styles;
  },
  flatten(style: unknown): unknown {
    return style;
  },
  hairlineWidth: 1,
  absoluteFill: {},
};

type AppStateListener = (state: string) => void;
const appStateListeners = new Set<AppStateListener>();
export const AppState = {
  addEventListener(_event: string, listener: AppStateListener) {
    appStateListeners.add(listener);
    return { remove: () => appStateListeners.delete(listener) };
  },
  /** Tests fire this to bring the app back to the front (N1c retry path). */
  __fire(nextState: string) {
    for (const listener of Array.from(appStateListeners)) listener(nextState);
  },
  __listenerCount() {
    return appStateListeners.size;
  },
};

type AlertButton = { text?: string; onPress?: () => void; style?: string };
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[]) {
    Alert.__last = { title, message, buttons: buttons ?? [] };
    Alert.calls.push(Alert.__last);
  },
  __last: null as null | { title: string; message?: string; buttons: AlertButton[] },
  calls: [] as Array<{ title: string; message?: string; buttons: AlertButton[] }>,
};

export const I18nManager = {
  allowRTL() {},
  forceRTL() {},
  doLeftAndRightSwapInRTL: true,
  isRTL: false,
};

export const Platform = {
  OS: 'ios' as const,
  select<T>(options: { ios?: T; android?: T; default?: T }): T | undefined {
    return options.ios ?? options.default;
  },
};

/** ui.tsx uses Animated only in EmptyState — nothing the tests assert on. */
class AnimatedValue {
  value: number;
  constructor(value: number) {
    this.value = value;
  }
  setValue(value: number) {
    this.value = value;
  }
}
const noopAnimation = { start: (_cb?: (result: { finished: boolean }) => void) => {}, stop: () => {} };
export const Animated = {
  Value: AnimatedValue,
  View: makeStubComponent('Animated.View'),
  loop: () => noopAnimation,
  sequence: () => noopAnimation,
  timing: () => noopAnimation,
};


export const FlatList = makeStubComponent('FlatList');
export const Modal = makeStubComponent('Modal');
export const RefreshControl = makeStubComponent('RefreshControl');
export const KeyboardAvoidingView = makeStubComponent('KeyboardAvoidingView');
export const Linking = {
  openURL: async () => {},
  openSettings: async () => {},
  canOpenURL: async () => true,
  addEventListener: () => ({ remove: () => {} }),
  removeEventListener: () => {},
};

export const Dimensions = { get: () => ({ width: 390, height: 844 }) };
export const Keyboard = { dismiss: () => {} };
export const Easing = {};

/**
 * expo-router stand-in: the real navigation never loads. Redirects are
 * recorded so tests can assert the sign-in redirect; params are settable.
 * Imported ONLY through jest.mock('expo-router').
 */
import React from 'react';
import { makeStubComponent } from './react-native-stub';

const state = {
  params: { id: 'exam-1' } as Record<string, string | string[] | undefined>,
  redirects: [] as string[],
  routerCalls: [] as Array<{ action: string; href: string }>,
};

export function __reset(): void {
  state.params = { id: 'exam-1' };
  state.redirects = [];
  state.routerCalls = [];
}

export function __setParams(params: Record<string, string | string[] | undefined>): void {
  state.params = params;
}

export function __redirects(): string[] {
  return state.redirects;
}

function useRouter() {
  return router;
}

const router = {
  replace(href: string) {
    state.routerCalls.push({ action: 'replace', href });
  },
  push(href: string) {
    state.routerCalls.push({ action: 'push', href });
  },
  back() {
    state.routerCalls.push({ action: 'back', href: '' });
  },
  canDismiss: () => true,
};

function useLocalSearchParams() {
  return state.params;
}

function usePathname() {
  return '/exams/exam-1/take';
}

const Redirect = (props: { href: string }) => {
  state.redirects.push(props.href);
  return null;
};


/** Screens refresh on focus — the stub runs the effect once per mount. */
export function useFocusEffect(effect: () => void | (() => void)): void {
  React.useEffect(() => effect(), [effect]);
}

export const Link = makeStubComponent('Link');
export const Stack = makeStubComponent('Stack');

export default { useRouter, useLocalSearchParams, usePathname, router, Redirect };
export { useRouter, router, useLocalSearchParams, usePathname, Redirect };

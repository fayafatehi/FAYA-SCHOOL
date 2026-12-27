/**
 * Shared contexts so screens (inside and outside the tab group) read the same
 * fetched data: portal summary, message lists, and the selected child.
 */
import React, { createContext, useContext, useMemo, useState } from 'react';
import { useMessages, useSummary, type MessagesResource, type SummaryResource } from './use-summary';
import type { ChildSummary } from './types';

const SummaryContext = createContext<SummaryResource | null>(null);

export function SummaryProvider({ children }: { children: React.ReactNode }) {
  const value = useSummary();
  return <SummaryContext.Provider value={value}>{children}</SummaryContext.Provider>;
}

export function useSummaryContext(): SummaryResource {
  const ctx = useContext(SummaryContext);
  if (!ctx) throw new Error('useSummaryContext must be used inside <SummaryProvider>');
  return ctx;
}

const MessagesContext = createContext<MessagesResource | null>(null);

export function MessagesProvider({ children }: { children: React.ReactNode }) {
  const value = useMessages();
  return <MessagesContext.Provider value={value}>{children}</MessagesContext.Provider>;
}

export function useMessagesContext(): MessagesResource {
  const ctx = useContext(MessagesContext);
  if (!ctx) throw new Error('useMessagesContext must be used inside <MessagesProvider>');
  return ctx;
}

// ---------------------------------------------- batch 2: child switcher

export type ChildSelectionValue = {
  /** Children from the shared portal summary (empty while loading). */
  children: ChildSummary[];
  /** Index into `children` of the currently selected child. */
  selectedIndex: number;
  setSelectedIndex: (index: number) => void;
  /** Convenience: the selected child, or null when none. */
  selected: ChildSummary | null;
  /** studentId of the selected child, or null when none. */
  selectedStudentId: string | null;
};

const ChildSelectionContext = createContext<ChildSelectionValue | null>(null);

/**
 * Drives the Overview quick-action targets: the Fees/Absences screens (and
 * the Appointments child picker) reuse the child picked on the Overview tab.
 * Falls back to index 0 whenever the list shrinks (session reload, etc.).
 */
export function ChildSelectionProvider({ children }: { children: React.ReactNode }) {
  const summary = useSummaryContext();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const list = summary.data?.children ?? [];
  const safeIndex = selectedIndex >= 0 && selectedIndex < list.length ? selectedIndex : 0;

  const value = useMemo<ChildSelectionValue>(
    () => ({
      children: list,
      selectedIndex: safeIndex,
      setSelectedIndex,
      selected: list[safeIndex] ?? null,
      selectedStudentId: list[safeIndex]?.studentId ?? null,
    }),
    [list, safeIndex],
  );

  return <ChildSelectionContext.Provider value={value}>{children}</ChildSelectionContext.Provider>;
}

export function useChildSelection(): ChildSelectionValue {
  const ctx = useContext(ChildSelectionContext);
  if (!ctx) throw new Error('useChildSelection must be used inside <ChildSelectionProvider>');
  return ctx;
}

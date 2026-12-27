/**
 * Shared contexts so screens (inside and outside the tab group) read the same
 * fetched data: portal summary and message lists.
 */
import React, { createContext, useContext } from 'react';
import { useMessages, useSummary, type MessagesResource, type SummaryResource } from './use-summary';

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

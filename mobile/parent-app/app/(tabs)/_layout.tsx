/**
 * Bottom tabs: Overview / Notifications / Messages / Settings.
 * Guards redirect by auth status; unread badge counts come from the shared
 * portal summary context (provided at the app root alongside the selected
 * child, so the batch-2 stack screens reuse the same data).
 */
import React from 'react';
import { Redirect, Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth-context';
import { useSummaryContext } from '@/lib/app-providers';
import { Splash } from '@/components/splash';
import { theme } from '@/theme';

function TabsNavigator() {
  const { t } = useT();
  const summary = useSummaryContext();
  const unreadNotifications = summary.data?.unreadNotifications ?? 0;
  const unreadMessages = summary.data?.unreadMessages ?? 0;

  const badge = (count: number) =>
    count > 0 ? count : undefined;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.muted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
        tabBarStyle: {
          backgroundColor: theme.colors.paper,
          borderTopColor: theme.colors.border,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabs.overview'),
          tabBarIcon: ({ color, size }) => <Feather name="home" size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: t('tabs.notifications'),
          tabBarIcon: ({ color, size }) => <Feather name="bell" size={size} color={color as string} />,
          tabBarBadge: badge(unreadNotifications),
          tabBarBadgeStyle: { backgroundColor: theme.colors.danger, color: '#FFFFFF' },
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: t('tabs.messages'),
          tabBarIcon: ({ color, size }) => <Feather name="message-square" size={size} color={color as string} />,
          tabBarBadge: badge(unreadMessages),
          tabBarBadgeStyle: { backgroundColor: theme.colors.danger, color: '#FFFFFF' },
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t('tabs.settings'),
          tabBarIcon: ({ color, size }) => <Feather name="settings" size={size} color={color as string} />,
        }}
      />
    </Tabs>
  );
}

export default function TabsLayout() {
  const { status } = useAuth();
  if (status === 'booting' || status === 'bootError') return <Splash />;
  if (status === 'anon') return <Redirect href="/login" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notParent') return <Redirect href="/not-parent" />;

  // Data providers are mounted once at the app root (see app/_layout.tsx).
  return <TabsNavigator />;
}

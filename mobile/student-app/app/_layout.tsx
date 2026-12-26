/**
 * Root layout: providers + auth gate.
 * While booting (or when boot fails) only the splash is mounted; afterwards
 * app/index.tsx redirects by auth status (login / mfa / not-student / tabs).
 * The portal data providers (summary / messages) live here so both the tab
 * group and the stack screens (absences, compose) share one fetch per user.
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider, applyRtlPreferences } from '@/i18n';
import { AuthProvider, useAuth } from '@/lib/auth-context';
import { MessagesProvider, SummaryProvider } from '@/lib/app-providers';
import { Splash } from '@/components/splash';
import { theme } from '@/theme';

// Enable RTL support as early as possible (Arabic-first app).
applyRtlPreferences('ar');

function RootNavigator() {
  const { status } = useAuth();
  if (status === 'booting' || status === 'bootError') {
    return <Splash />;
  }
  return (
    <SummaryProvider>
      <MessagesProvider>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: theme.colors.mist },
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="login" />
          <Stack.Screen name="mfa" />
          <Stack.Screen name="not-student" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="absences" />
          <Stack.Screen name="messages/compose" />
          <Stack.Screen name="homework" />
          <Stack.Screen name="homework/[id]" />
          <Stack.Screen name="courses" />
          <Stack.Screen name="courses/[id]" />
          <Stack.Screen name="courses/[id]/lesson" />
          <Stack.Screen name="exams" />
          <Stack.Screen name="exams/[id]" />
          <Stack.Screen name="exams/[id]/take" />
          <Stack.Screen name="report-cards" />
        </Stack>
      </MessagesProvider>
    </SummaryProvider>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.flex}>
      <SafeAreaProvider>
        <I18nProvider>
          <AuthProvider>
            <RootNavigator />
            <StatusBar style="dark" />
          </AuthProvider>
        </I18nProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
});

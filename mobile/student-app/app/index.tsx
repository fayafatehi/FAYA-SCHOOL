/**
 * Entry redirect: routes by auth status once bootstrapping has finished.
 */
import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth-context';

export default function IndexRoute() {
  const { status } = useAuth();
  if (status === 'authed') return <Redirect href="/(tabs)" />;
  if (status === 'pendingMfa') return <Redirect href="/mfa" />;
  if (status === 'notStudent') return <Redirect href="/not-student" />;
  return <Redirect href="/login" />;
}

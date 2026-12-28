import { Redirect, Stack } from 'expo-router';

import { showDevTools } from '@/platform/env';
import { devColors } from '@/ui/dev';

/**
 * Guards every `/dev/*` measurement and sample-data preview route. Release APKs redirect straight back to Home so
 * dev screens are never reachable in production builds (PLAN.md §3).
 */
export default function DevLayout() {
  if (!showDevTools()) return <Redirect href="/" />;
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: devColors.background },
        headerTintColor: devColors.ink,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: devColors.background },
      }}>
      <Stack.Screen name="usage" options={{ title: 'Usage signals' }} />
      <Stack.Screen name="focus" options={{ title: 'Focus monitor' }} />
      <Stack.Screen name="background" options={{ title: 'Background job' }} />
      <Stack.Screen name="brain" options={{ title: 'Brain design' }} />
      <Stack.Screen name="plan" options={{ title: 'Plan design (sample data)' }} />
      <Stack.Screen name="home" options={{ title: 'Home design (sample data)' }} />
      <Stack.Screen name="logs" options={{ title: 'Local logs' }} />
    </Stack>
  );
}

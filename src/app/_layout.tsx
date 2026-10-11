// Defines the background reconciliation task at startup (Android only; see the module).
import '@/platform/background';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { devColors } from '@/ui/dev';

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: devColors.background },
          headerTintColor: devColors.ink,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: devColors.background },
        }}>
        <Stack.Screen name="index" options={{ title: 'Brainrot' }} />
        <Stack.Screen name="dev/usage" options={{ title: 'Usage signals' }} />
        <Stack.Screen name="dev/focus" options={{ title: 'Focus monitor' }} />
        <Stack.Screen name="dev/background" options={{ title: 'Background job' }} />
        <Stack.Screen name="dev/brain" options={{ title: 'Brain sketches' }} />
      </Stack>
    </>
  );
}

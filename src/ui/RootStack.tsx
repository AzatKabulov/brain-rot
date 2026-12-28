import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { devColors } from '@/ui/dev';
import { theme } from '@/ui/kit';

/** The navigation stack, shared by the native layout and the web design preview. */
export function RootStack() {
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
        <Stack.Screen name="index" options={{ headerShown: false, contentStyle: { backgroundColor: theme.bg } }} />
        <Stack.Screen
          name="setup"
          options={{ headerShown: false, gestureEnabled: false, contentStyle: { backgroundColor: theme.bg } }}
        />
        <Stack.Screen name="plan" options={{ headerShown: false, contentStyle: { backgroundColor: theme.bg } }} />
        <Stack.Screen name="dev/usage" options={{ title: 'Usage signals' }} />
        <Stack.Screen name="dev/focus" options={{ title: 'Focus monitor' }} />
        <Stack.Screen name="dev/background" options={{ title: 'Background job' }} />
        <Stack.Screen name="dev/brain" options={{ title: 'Brain design' }} />
        <Stack.Screen name="dev/plan" options={{ title: 'Plan design (sample data)' }} />
        <Stack.Screen name="dev/home" options={{ title: 'Home design (sample data)' }} />
        <Stack.Screen name="dev/logs" options={{ title: 'Local logs' }} />
      </Stack>
    </>
  );
}

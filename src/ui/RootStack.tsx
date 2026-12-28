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
        <Stack.Screen name="dev" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}

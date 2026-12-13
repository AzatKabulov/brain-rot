// Defines the background reconciliation task at startup. Metro loads background.android.ts on Android and
// a no-op stub everywhere else, so the iPhone and web never import the native job modules.
import '@/platform/background';

import { FontGate } from '@/ui/fonts';
import { RootStack } from '@/ui/RootStack';

export default function RootLayout() {
  return (
    <FontGate>
      <RootStack />
    </FontGate>
  );
}

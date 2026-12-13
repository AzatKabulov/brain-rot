import { Redirect, router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { configureHaptics } from '../../platform/haptics';
import { useApp } from '../../state/app';
import { useForegroundRefresh, useInstalledApps } from '../../ui/hooks';
import { Body, Button, Card, Heading, Screen } from '../../ui/kit';
import { color } from '../../ui/theme';
import { AccountSheet } from '../account/AccountSheet';
import { TrackedAppsSheet } from '../apps/TrackedAppsSheet';
import { InsightsSheet } from '../insights/InsightsSheet';
import { BrainInfoSheet } from './BrainInfoSheet';
import { FocusStartSheet } from './FocusStartSheet';
import { HomeContent, type SheetName } from './HomeContent';
import { ResultSheet } from './ResultSheet';
import { SettingsSheet } from './SettingsSheet';
import { ShopSheet } from './ShopSheet';

export function HomeScreen() {
  const { status, error, home, result, celebrate, init, refresh, endFocus, dismissResult, syncNow } = useApp();
  const { labels } = useInstalledApps();
  const [sheet, setSheet] = useState<SheetName>(null);

  useEffect(() => {
    void init();
  }, [init]);
  const tick = useCallback(() => void refresh(), [refresh]);
  useForegroundRefresh(tick);

  const vibrate = home?.prefs.haptics ?? true;
  useEffect(() => {
    configureHaptics(vibrate);
  }, [vibrate]);

  if (status === 'loading' && !home) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: color.bg }}>
        <ActivityIndicator color={color.accent} size="large" />
      </View>
    );
  }
  if (!home) {
    return (
      <Screen>
        <Card>
          <Heading>Something went wrong</Heading>
          <Body dim>{error ?? 'The app could not open its storage.'}</Body>
          <Button label="Try again" onPress={() => void init()} />
        </Card>
      </Screen>
    );
  }
  if (!home.prefs.onboarded) return <Redirect href="/setup" />;

  const observing = home.tracking === 'active';
  const sessionActive = home.session !== null;

  return (
    <>
      <HomeContent
        home={home}
        labels={labels}
        celebrate={celebrate}
        error={error}
        actions={{
          onOpen: setSheet,
          onEndFocus: endFocus,
          onElapsed: tick,
          onCheckAgain: () => void syncNow(),
          onOpenPlan: () => router.push('/plan'),
        }}
      />

      <FocusStartSheet
        visible={sheet === 'focus' && !sessionActive}
        routines={home.routines}
        observed={observing}
        onClose={() => setSheet(null)}
      />
      <ShopSheet
        visible={sheet === 'shop'}
        balance={home.balance}
        owned={home.owned}
        equipped={home.equipped}
        onClose={() => setSheet(null)}
      />
      <BrainInfoSheet visible={sheet === 'info'} home={home} onClose={() => setSheet(null)} />
      <InsightsSheet visible={sheet === 'insights'} labels={labels} onClose={() => setSheet(null)} />
      <SettingsSheet
        visible={sheet === 'settings'}
        home={home}
        onClose={() => setSheet(null)}
        onOpenApps={() => setSheet('apps')}
        onOpenAccount={() => setSheet('account')}
      />
      <AccountSheet visible={sheet === 'account'} home={home} onClose={() => setSheet(null)} />
      <TrackedAppsSheet
        visible={sheet === 'apps'}
        tracked={home.tracked}
        canTrack={home.tracking !== 'unavailable'}
        onClose={() => setSheet(null)}
      />
      <ResultSheet result={result} onClose={dismissResult} />
    </>
  );
}

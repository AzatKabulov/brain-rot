import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { AppState, Platform, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { notificationsAllowed, requestNotifications } from '../../platform/permissions';
import { openUsageAccessSettings, usageAvailability, type UsageAvailability } from '../../platform/usage';
import { useApp } from '../../state/app';
import { Brain } from '../../ui/brain/Brain';
import { lookFromLoads } from '../../ui/brain/scene';
import { useInstalledApps } from '../../ui/hooks';
import { Body, Button, Card, Field, Hero, Pill, Row, Screen, SectionTitle, Small, theme } from '../../ui/kit';
import { color } from '../../ui/theme';
import { AppPicker, suggestedSelection } from '../apps/AppPicker';

type Step = 'welcome' | 'name' | 'access' | 'apps' | 'notifications';

const fresh = lookFromLoads(0, 0);

/** First run: name the brain, grant usage access, choose apps, allow reminders. Every step explains why it asks. */
export function SetupFlow() {
  const finishSetup = useApp((s) => s.finishSetup);
  const canObserve = Platform.OS === 'android' && usageAvailability() !== 'unavailable';
  const steps: Step[] = useMemo(
    () => (canObserve ? ['welcome', 'name', 'access', 'apps', 'notifications'] : ['welcome', 'name']),
    [canObserve],
  );

  const [index, setIndex] = useState(0);
  const [name, setName] = useState('Brainy');
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { apps, loading } = useInstalledApps();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const step = steps[index];
  const last = index === steps.length - 1;
  const selected = picked ?? suggestedSelection(apps);

  const finish = async () => {
    setSaving(true);
    setProblem(null);
    try {
      await finishSetup(name, canObserve ? [...selected] : []);
      router.replace('/');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
      setSaving(false);
    }
  };
  const next = () => (last ? void finish() : setIndex(index + 1));
  const back = () => setIndex(Math.max(0, index - 1));

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <Screen contentStyle={{ flexGrow: 1 }}>
        <StepDots index={index} count={steps.length} />

        {step === 'welcome' ? (
          <>
            <View style={{ alignItems: 'center' }}>
              <Brain look={fresh} condition={fresh.condition} size={Math.min(width - 32, 300)} />
            </View>
            <Hero style={{ textAlign: 'center' }}>Meet your brain</Hero>
            <Body style={{ textAlign: 'center' }}>
              It gets foggy when you scroll in the apps you pick, and clears when you take breaks or do a focus session.
              It is a game, not a health measure.
            </Body>
            <Body dim style={{ textAlign: 'center' }}>
              Nothing is ever blocked and there are no daily targets.
            </Body>
          </>
        ) : null}

        {step === 'name' ? (
          <Card>
            <SectionTitle icon="heart">Name your brain</SectionTitle>
            <Field label="Name" value={name} onChangeText={setName} maxLength={24} placeholder="Brainy" />
            <Small>You can change this any time in settings.</Small>
          </Card>
        ) : null}

        {step === 'access' ? <AccessStep /> : null}

        {step === 'apps' ? (
          <>
            <Card>
              <SectionTitle icon="apps">Which apps should count?</SectionTitle>
              <Body dim>The brain only follows the apps you choose. All of them stay fully usable.</Body>
            </Card>
            {loading ? (
              <Body dim>Looking at your apps…</Body>
            ) : (
              <AppPicker apps={apps} selected={selected} onChange={setPicked} />
            )}
          </>
        ) : null}

        {step === 'notifications' ? <NotificationsStep /> : null}

        {problem ? (
          <Card tone="bad">
            <Body accessibilityLiveRegion="polite">Could not finish setup: {problem}</Body>
          </Card>
        ) : null}
      </Screen>
      <Row
        style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: insets.bottom + 12, backgroundColor: theme.bg }}>
        {index > 0 ? <Button label="Back" tone="ghost" onPress={back} disabled={saving} style={{ flex: 1 }} /> : null}
        <Button
          label={last ? 'Start' : 'Continue'}
          onPress={next}
          loading={saving}
          disabled={step === 'name' && name.trim().length === 0}
          style={{ flex: 2 }}
        />
      </Row>
    </View>
  );
}

/** Where you are in setup: a dot per step. The words are for a screen reader. */
function StepDots({ index, count }: { index: number; count: number }) {
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${index + 1} of ${count}`}
      accessibilityValue={{ min: 1, max: count, now: index + 1 }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', minHeight: 24 }}>
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={{
            height: 8,
            width: i === index ? 26 : 8,
            borderRadius: 4,
            backgroundColor: i <= index ? color.accentStrong : color.line,
          }}
        />
      ))}
    </View>
  );
}

function AccessStep() {
  const [access, setAccess] = useState<UsageAvailability>(() => usageAvailability());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setAccess(usageAvailability()); // back from the system settings screen
    });
    return () => sub.remove();
  }, []);

  return (
    <Card>
      <SectionTitle icon="lock">Allow usage access</SectionTitle>
      <Body>
        Android keeps a log of which app is in front and when the screen is on. Granting “usage access” lets Brainrot
        read that log. It never sees messages, feed content, or what you do inside an app.
      </Body>
      {access === 'granted' ? (
        <Pill label="Access granted" tone="good" />
      ) : (
        <>
          <Pill label="Access not granted yet" tone="warn" />
          <Button label="Open usage access settings" onPress={openUsageAccessSettings} />
          <Small>
            Find Brainrot in the list and switch it on, then come back. You can also continue and grant it later; the
            brain stays paused until then.
          </Small>
        </>
      )}
    </Card>
  );
}

function NotificationsStep() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    void notificationsAllowed().then(setAllowed);
  }, []);

  return (
    <Card>
      <SectionTitle icon="bell">Gentle reminders</SectionTitle>
      <Body>
        During a focus session Brainrot can nudge you when a work block ends, a break is over, or you open a tracked app
        mid-block. You can turn reminders off any time.
      </Body>
      {allowed ? (
        <Pill label="Notifications allowed" tone="good" />
      ) : (
        <Button
          label="Allow notifications"
          tone="secondary"
          onPress={() => void requestNotifications().then(setAllowed)}
        />
      )}
    </Card>
  );
}

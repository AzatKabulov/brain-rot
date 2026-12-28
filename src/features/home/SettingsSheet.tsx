import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, AppState } from 'react-native';

import { showDevTools } from '../../platform/env';
import { notificationsAllowed, requestNotifications } from '../../platform/permissions';
import { openUsageAccessSettings } from '../../platform/usage';
import type { HomeData } from '../../services/home';
import { useApp } from '../../state/app';
import { INTENSITIES, INTENSITY_LIMITS } from '../../domain/coaching/plan-schema';
import { Body, Button, Card, Chip, Field, Pill, Row, SectionTitle, Sheet, Small, SwitchRow } from '../../ui/kit';

const TRACKING_PILL = {
  active: { label: 'Tracking is on', tone: 'good' as const },
  limited: { label: 'Usage access is off', tone: 'warn' as const },
  unavailable: { label: 'Not available on this phone', tone: 'dim' as const },
};

export function SettingsSheet({
  visible,
  home,
  onClose,
  onOpenApps,
  onOpenAccount,
}: {
  visible: boolean;
  home: HomeData;
  onClose: () => void;
  onOpenApps: () => void;
  onOpenAccount: () => void;
}) {
  const { setPrefs, clearHistory, refresh } = useApp();
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? home.prefs.name;
  const [notifications, setNotifications] = useState<boolean | null>(null);

  useEffect(() => {
    if (!visible) return;
    void notificationsAllowed().then(setNotifications);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        void notificationsAllowed().then(setNotifications);
        void refresh(); // access may have just been granted in system settings
      }
    });
    return () => sub.remove();
  }, [visible, refresh]);

  const saveName = () => {
    const trimmed = name.trim();
    if (trimmed && trimmed !== home.prefs.name) void setPrefs({ name: trimmed.slice(0, 24) });
    setDraft(null);
  };

  const confirmClear = () =>
    Alert.alert(
      'Clear history and reset the brain?',
      'This removes your usage history and focus sessions and starts the brain fresh. Your coins, purchases, and cosmetics stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: () => void clearHistory().then(onClose) },
      ],
    );

  const tracking = TRACKING_PILL[home.tracking];

  return (
    <Sheet visible={visible} title="Settings" onClose={onClose}>
      <Card>
        <SectionTitle icon="apps">Tracking</SectionTitle>
        <Pill label={tracking.label} tone={tracking.tone} />
        {home.tracking === 'unavailable' ? (
          <Body dim>This phone cannot see other apps. Your Android phone does the tracking.</Body>
        ) : (
          <>
            <Body dim>
              {home.tracking === 'active'
                ? `Counting ${home.tracked.length} app${home.tracked.length === 1 ? '' : 's'}. Only which app is in front and when the screen is on are observed. Never messages or content.`
                : 'Turn on usage access so the brain can follow your habits. Until then it stays paused.'}
            </Body>
            <Row>
              <Button label="Choose apps" tone="secondary" onPress={onOpenApps} style={{ flex: 1 }} />
              {home.tracking !== 'active' ? (
                <Button label="Open access settings" onPress={openUsageAccessSettings} style={{ flex: 1 }} />
              ) : null}
            </Row>
          </>
        )}
      </Card>

      <Card>
        <SectionTitle icon="heart">Your brain</SectionTitle>
        <Field label="Name" value={name} onChangeText={setDraft} maxLength={24} />
        <Button
          label="Save name"
          tone="ghost"
          onPress={saveName}
          disabled={!name.trim() || name.trim() === home.prefs.name}
        />
      </Card>

      <Card>
        <SectionTitle icon="bell">Reminders, motion, and feel</SectionTitle>
        <SwitchRow
          label="Focus reminders"
          hint="One gentle nudge when a tracked app opens during a work block. Your apps always stay usable."
          value={home.prefs.reminders}
          onValueChange={(reminders) => void setPrefs({ reminders })}
        />
        {notifications === false ? (
          <Row>
            <Pill label="Notifications are off" tone="warn" />
            <Button label="Allow" tone="secondary" onPress={() => void requestNotifications().then(setNotifications)} />
          </Row>
        ) : null}
        <SwitchRow
          label="Keep the brain still"
          hint="Turns off its idle animation. Your phone's reduce-motion setting is always respected."
          value={home.prefs.motion === 'still'}
          onValueChange={(still) => void setPrefs({ motion: still ? 'still' : 'system' })}
        />
        <SwitchRow
          label="Gentle vibrations"
          hint="A small buzz when a block ends, coins arrive, or you buy something. It is never the only sign, and it stays on this phone."
          value={home.prefs.haptics}
          onValueChange={(haptics) => void setPrefs({ haptics })}
        />
      </Card>

      {home.account.configured ? (
        <Card>
          <SectionTitle icon="plan">AI plan</SectionTitle>
          <SwitchRow
            label="Use AI for plans"
            hint="When you ask for a plan, a summary of your numbers goes to an AI service (Groq) through your account. You see it first, and nothing is sent until you ask."
            value={home.prefs.aiSharing}
            onValueChange={(aiSharing) => void setPrefs({ aiSharing })}
          />
          <Small>How ambitious the suggestions are</Small>
          <Row style={{ flexWrap: 'wrap' }}>
            {INTENSITIES.map((i) => (
              <Chip
                key={i}
                label={i.charAt(0).toUpperCase() + i.slice(1)}
                selected={home.prefs.coachIntensity === i}
                onPress={() => void setPrefs({ coachIntensity: i })}
              />
            ))}
          </Row>
          <Small>{INTENSITY_LIMITS[home.prefs.coachIntensity].description}</Small>
          <Button
            label="Open plan"
            tone="secondary"
            onPress={() => {
              onClose();
              router.push('/plan');
            }}
          />
        </Card>
      ) : null}

      {home.account.configured ? (
        <Card>
          <SectionTitle icon="account">Account</SectionTitle>
          <Pill
            label={
              home.account.signedIn
                ? `Signed in as ${home.account.email ?? 'your account'}`
                : 'Guest: data stays on this phone'
            }
            tone={home.account.signedIn ? 'good' : 'dim'}
          />
          <Body dim>
            {home.account.signedIn
              ? 'Your progress is backed up, and your phones share one brain, coins, and cosmetics.'
              : 'Optional. Sign in to back up your progress and to see your Android phone’s brain on your iPhone.'}
          </Body>
          <Button
            label={home.account.signedIn ? 'Manage account' : 'Sign in'}
            tone="secondary"
            onPress={onOpenAccount}
          />
        </Card>
      ) : null}

      <Card>
        <SectionTitle icon="lock">Your data</SectionTitle>
        <Body dim>
          {home.account.signedIn
            ? 'Stored on this phone and in your account: which tracked app was in front and when, your focus sessions, coins, and cosmetics. '
            : 'Everything stays on this phone: which tracked app was in front and when, your focus sessions, coins, and cosmetics. '}
          No messages, feed content, or browsing are ever collected.
        </Body>
        <Button label="Clear history and reset the brain" tone="ghost" onPress={confirmClear} />
        {home.account.signedIn ? (
          <Small>
            Clearing history here also clears this phone’s history in your account. Coins and cosmetics stay.
          </Small>
        ) : null}
      </Card>

      {showDevTools() ? (
        <Card>
          <SectionTitle icon="code">Developer tools</SectionTitle>
          <Small>Measurements and previews used while building the app.</Small>
          <Row style={{ flexWrap: 'wrap' }}>
            <Button
              label="Usage signals"
              tone="ghost"
              onPress={() => {
                onClose();
                router.push('/dev/usage');
              }}
            />
            <Button
              label="Focus monitor"
              tone="ghost"
              onPress={() => {
                onClose();
                router.push('/dev/focus');
              }}
            />
            <Button
              label="Background job"
              tone="ghost"
              onPress={() => {
                onClose();
                router.push('/dev/background');
              }}
            />
            <Button
              label="Brain design"
              tone="ghost"
              onPress={() => {
                onClose();
                router.push('/dev/brain');
              }}
            />
            <Button
              label="Plan design"
              tone="ghost"
              onPress={() => {
                onClose();
                router.push('/dev/plan');
              }}
            />
            <Button
              label="Home design"
              tone="ghost"
              onPress={() => {
                onClose();
                router.push('/dev/home');
              }}
            />
            <Button
              label="Local logs"
              tone="ghost"
              onPress={() => {
                onClose();
                router.push('/dev/logs');
              }}
            />
          </Row>
        </Card>
      ) : null}
    </Sheet>
  );
}

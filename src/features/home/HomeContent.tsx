import { Pressable, useWindowDimensions, View } from 'react-native';

import { STATE_LABELS } from '../../domain/condition/curve';
import type { HomeData } from '../../services/home';
import { Brain } from '../../ui/brain/Brain';
import { lookFromLoads } from '../../ui/brain/scene';
import { formatAgo, formatDateTime, formatMinutes } from '../../ui/format';
import { Body, Button, Card, Heading, Icon, IconButton, Pill, Row, Screen, Small, Title } from '../../ui/kit';
import { color } from '../../ui/theme';
import { ComparisonCard } from './ComparisonCard';
import { FocusPanel } from './FocusPanel';
import { MomentBanner } from './MomentBanner';
import { OtherSessionCard } from './OtherSessionCard';
import { StatsCard } from './StatsCard';

export type SheetName = 'focus' | 'shop' | 'settings' | 'apps' | 'info' | 'account' | 'insights' | null;

/** One line that says where the numbers come from and how fresh they are. */
export function freshnessLine(home: HomeData): string {
  if (home.source.kind === 'none') return '';
  if (home.tracking === 'limited') return 'Usage access is off, so the brain is paused.';
  const remote = home.source.kind === 'remote';
  if (home.coveredUntil === null) {
    return remote ? 'Waiting for the first update from your Android phone.' : 'Starting to watch now.';
  }
  const ago = formatAgo(home.now, home.coveredUntil);
  if (home.brain === 'stale') {
    return remote
      ? `Android · last updated ${ago}. Open Brainrot on your Android phone to catch up.`
      : `Out of date: last observed ${ago}. Open the app to catch up.`;
  }
  return remote ? `Android · updated ${ago}` : `Updated ${ago}`;
}

/** The brain's state in words, so the picture is never the only signal. */
export function stateTitle(home: HomeData): string {
  if (home.brain === 'paused') return 'Paused';
  if (home.brain === 'gathering') return 'Gathering data';
  return STATE_LABELS[home.state];
}

export type HomeActions = {
  onOpen: (sheet: SheetName) => void;
  onEndFocus: () => Promise<void>;
  onElapsed: () => void;
  onCheckAgain: () => void;
  onOpenPlan: () => void;
};

/**
 * Everything Home shows, given the data. No storage, network, or navigation of its own, so the design page can show
 * every state with sample data (and say so).
 */
export function HomeContent({
  home,
  labels,
  celebrate,
  error,
  actions,
}: {
  home: HomeData;
  labels: ReadonlyMap<string, string>;
  celebrate: number;
  error: string | null;
  actions: HomeActions;
}) {
  const { width } = useWindowDimensions();
  const stage = Math.min(width - 32, 340);
  const look = lookFromLoads(home.fog, home.buildup);
  const freshness = freshnessLine(home);

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`About ${home.prefs.name}`}
          onPress={() => actions.onOpen('info')}
          style={{ minHeight: 48, justifyContent: 'center', flex: 1 }}>
          <Title numberOfLines={1}>{home.prefs.name}</Title>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${home.balance} coins. Open the shop`}
          onPress={() => actions.onOpen('shop')}
          style={{ minHeight: 44, justifyContent: 'center' }}>
          <Pill label={`${home.balance}`} tone="accent" icon="coins" />
        </Pressable>
        <IconButton icon="settings" label="Settings" onPress={() => actions.onOpen('settings')} />
      </Row>

      <View style={{ alignItems: 'center', gap: 10 }}>
        <Brain
          look={look}
          condition={home.condition}
          mode={home.brain}
          size={stage}
          animated={home.prefs.motion !== 'still'}
          celebrate={celebrate}
          cosmetics={home.equipped}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${stateTitle(home)}. What does this mean?`}
          onPress={() => actions.onOpen('info')}
          style={{ alignItems: 'center', gap: 4, minHeight: 48 }}>
          <Row gap={10} style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
            <Title>{stateTitle(home)}</Title>
            {home.brain === 'paused' || home.brain === 'gathering' ? null : (
              <Pill label={`${Math.round(home.condition)} / 100`} tone="dim" />
            )}
            {home.projected ? <Pill label="Projected" tone="accent" /> : null}
          </Row>
          <Body dim style={{ textAlign: 'center' }}>
            {home.why}
          </Body>
        </Pressable>
        {freshness ? <Small style={{ textAlign: 'center' }}>{freshness}</Small> : null}
        {home.projected ? (
          <Small style={{ textAlign: 'center' }}>
            Includes your focus time on this phone until your Android phone reports in.
          </Small>
        ) : null}
      </View>

      <MomentBanner home={home} />

      {error ? (
        <Card tone="warn">
          <Row gap={8}>
            <Icon name="warning" size={22} tint={color.warn} />
            <Body style={{ flex: 1 }}>Could not update just now: {error}</Body>
          </Row>
        </Card>
      ) : null}

      {home.tracking === 'limited' ? (
        <Card tone="warn">
          <Row gap={8}>
            <Icon name="lock" size={22} tint={color.warn} />
            <Heading>Usage access is off</Heading>
          </Row>
          <Body>
            The brain cannot follow your habits until you turn it back on. Time without access never counts as rest or
            as scrolling.
          </Body>
          <Button label="Open settings" tone="secondary" onPress={() => actions.onOpen('settings')} />
        </Card>
      ) : null}

      {home.source.kind === 'none' && home.account.configured ? (
        <Card>
          <Row gap={8}>
            <Icon name="phone" size={22} tint={color.accentStrong} />
            <Heading>See your Android brain here</Heading>
          </Row>
          {home.account.signedIn ? (
            <>
              <Body dim>
                Your Android phone has not reported in yet. Open Brainrot on it and sign in with{' '}
                {home.account.email ?? 'the same email'}.
              </Body>
              <Button label="Check again" tone="secondary" icon="refresh" onPress={actions.onCheckAgain} />
            </>
          ) : (
            <>
              <Body dim>
                Your iPhone cannot see other apps. Sign in with the same email as on your Android phone to see its
                brain, stats, and coins here. Focus sessions and the shop work either way.
              </Body>
              <Button label="Sign in" onPress={() => actions.onOpen('account')} />
            </>
          )}
        </Card>
      ) : null}

      {home.otherSession ? (
        <OtherSessionCard session={home.otherSession.session} deviceName={home.otherSession.deviceName} />
      ) : null}

      {home.session ? (
        <FocusPanel session={home.session} onEnd={actions.onEndFocus} onElapsed={actions.onElapsed} />
      ) : (
        <Button label="Start focus" icon="focus" onPress={() => actions.onOpen('focus')} />
      )}

      <StatsCard home={home} labels={labels} onOpenInsights={() => actions.onOpen('insights')} />

      <ComparisonCard home={home} labels={labels} />

      {home.account.configured ? (
        <Card>
          <Row gap={8}>
            <Icon name="plan" size={22} tint={color.accentStrong} />
            <Heading>Your 7-day plan</Heading>
          </Row>
          <Body dim>
            Once seven days have been fully observed, an AI can suggest a week of small swaps built from your own
            numbers. You choose whether to use it, and see exactly what it would be given first.
          </Body>
          <Button label="Open plan" tone="secondary" onPress={actions.onOpenPlan} />
        </Card>
      ) : null}

      {home.recentSessions.length > 0 ? (
        <Card>
          <Heading>Recent focus</Heading>
          {home.recentSessions.slice(0, 5).map(({ session, coins, deviceName, thisDevice }) => (
            <Row key={session.id} style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Body style={{ fontWeight: '700' }}>{session.routine.name}</Body>
                <Small>
                  {formatDateTime(session.startedAt)} ·{' '}
                  {formatMinutes((session.endedAt ?? session.startedAt) - session.startedAt)}
                  {thisDevice ? '' : ` · ${deviceName}`}
                  {session.settledAt === null ? ' · waiting for Android' : ''}
                </Small>
              </View>
              <Pill
                label={coins > 0 ? `+${coins}` : 'no coins'}
                tone={coins > 0 ? 'good' : 'dim'}
                icon={coins > 0 ? 'coins' : undefined}
              />
            </Row>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

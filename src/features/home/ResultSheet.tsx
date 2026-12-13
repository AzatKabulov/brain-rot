import { COIN_RULES } from '../../domain/rewards/coins';
import type { SettleResult } from '../../services/focus';
import { useApp } from '../../state/app';
import { Brain } from '../../ui/brain/Brain';
import { lookFromLoads } from '../../ui/brain/scene';
import { formatMinutes } from '../../ui/format';
import { Body, Button, Card, Icon, Numeral, Pill, Row, Sheet, Small } from '../../ui/kit';
import { color } from '../../ui/theme';

const rested = lookFromLoads(0, 0);

/** What a finished focus session earned, shown once. */
export function ResultSheet({ result, onClose }: { result: SettleResult | null; onClose: () => void }) {
  const equipped = useApp((s) => s.home?.equipped);
  if (!result)
    return (
      <Sheet visible={false} title="" onClose={onClose}>
        {null}
      </Sheet>
    );
  if (result.pending) {
    return (
      <Sheet visible title="Session ended" onClose={onClose} footer={<Button label="OK" onPress={onClose} />}>
        <Card tone="warn" style={{ gap: 6 }}>
          <Pill label="Waiting for your Android phone" tone="warn" icon="phone" />
          <Body>
            Your iPhone cannot see other apps, so your coins come from what your Android phone observed during this
            session. They arrive when it next reports in, usually within minutes of opening Brainrot there.
          </Body>
          <Small style={{ color: color.ink }}>
            If it does not report within a day, the session is counted on the timer instead.
          </Small>
        </Card>
      </Sheet>
    );
  }
  const blocks = result.settlement?.blocks ?? [];
  const eligibleMs = blocks.reduce((n, b) => n + b.eligibleMs, 0);
  const useMs = blocks.reduce((n, b) => n + b.useMs, 0);
  const timerBased = result.grants.some((g) => g.basis === 'timer');
  const early = result.session.endReason === 'early';
  const none = result.coins === 0;

  return (
    <Sheet
      visible
      title={early ? 'Session ended' : 'Session complete'}
      onClose={onClose}
      footer={<Button label="Nice" onPress={onClose} />}>
      <Card tone={none ? 'default' : 'tint'} style={{ alignItems: 'center', gap: 4 }}>
        {none ? null : <Brain look={rested} condition={rested.condition} size={150} celebrate={1} cosmetics={equipped} />}
        <Small>Coins earned</Small>
        <Row gap={8}>
          {none ? null : <Icon name="coins" size={34} tint={color.accent} />}
          <Numeral size={52} tone={none ? 'dim' : 'accent'} accessibilityLabel={none ? 'No coins' : `${result.coins} coins earned`}>
            {none ? '0' : `+${result.coins}`}
          </Numeral>
        </Row>
        {timerBased ? <Pill label="Counted on the timer" tone="warn" /> : null}
      </Card>
      {none && early ? (
        <Body>
          That was under {COIN_RULES.qualifyMin} eligible minutes, so there is no credit this time. Every minute away
          from your tracked apps still helps your brain.
        </Body>
      ) : null}
      {result.settlement ? (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Body>Eligible focus</Body>
            <Body style={{ fontWeight: '700' }}>{formatMinutes(eligibleMs)}</Body>
          </Row>
          <Row style={{ justifyContent: 'space-between' }}>
            <Body style={{ flex: 1 }}>In tracked apps (not counted)</Body>
            <Body style={{ fontWeight: '700' }}>{formatMinutes(useMs)}</Body>
          </Row>
        </Card>
      ) : null}
      {timerBased ? (
        <Small>
          Time this phone could not observe still earns coins, labeled timer-based. It never changes the brain.
        </Small>
      ) : null}
      {result.session.intention ? <Small>You worked on: {result.session.intention}</Small> : null}
    </Sheet>
  );
}

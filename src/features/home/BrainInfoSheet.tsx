import { STATE_LABELS } from '../../domain/condition/curve';
import type { HomeData } from '../../services/home';
import { Body, Card, Heading, Row, Sheet, Small } from '../../ui/kit';

/** What the brain means, in plain words, plus the exact numbers behind it. */
export function BrainInfoSheet({ visible, home, onClose }: { visible: boolean; home: HomeData; onClose: () => void }) {
  return (
    <Sheet visible={visible} title={`About ${home.prefs.name}`} onClose={onClose}>
      <Card tone="tint">
        <Body>Your brain reflects your tracked phone habits. It is not a measure of brain health.</Body>
      </Card>
      <Heading>How it works</Heading>
      <Body>
        Scrolling in your tracked apps fogs things up. After 10 minutes away from them, the fog starts clearing: slowly
        while you use other apps, faster with the phone down, fastest in a focus session.
      </Body>
      <Body>
        Heavy days also leave build-up that fades over a couple of days. That is why a rough week shows even after a
        good evening.
      </Body>
      <Body>
        Time your phone could not observe never changes anything. It does not count as scrolling, and it does not count
        as rest.
      </Body>
      <Heading>Right now</Heading>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Body>State</Body>
          <Body style={{ fontWeight: '700' }}>{STATE_LABELS[home.state]}</Body>
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <Body>Condition</Body>
          <Body style={{ fontWeight: '700' }}>{Math.round(home.condition)} / 100</Body>
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <Body>Fog (hours)</Body>
          <Body style={{ fontWeight: '700' }}>{home.fog.toFixed(1)}</Body>
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <Body>Build-up (days)</Body>
          <Body style={{ fontWeight: '700' }}>{home.buildup.toFixed(1)}</Body>
        </Row>
        <Small>Measured in minute-equivalents: one minute in a tracked app counts as one.</Small>
      </Card>
    </Sheet>
  );
}

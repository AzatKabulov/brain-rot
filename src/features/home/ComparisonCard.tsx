import { useState } from 'react';
import { Linking, View } from 'react-native';

import { LINKS_VERIFIED_ON, type ActivityKind } from '../../domain/alternatives/catalog';
import { selectCard } from '../../domain/alternatives/select';
import { pickCardSource } from '../../domain/insights/cardSource';
import type { HomeData } from '../../services/home';
import { Body, Button, Card, Eyebrow, Heading, Icon, Row, Sheet, Small } from '../../ui/kit';
import { color, radius, type IconName } from '../../ui/theme';

const ACTIVITY_ART: Record<ActivityKind, { icon: IconName; bg: string; tint: string; dot: string }> = {
  reading: { icon: 'book', bg: color.accentSoft, tint: color.accentStrong, dot: color.sun },
  learning: { icon: 'spark', bg: color.warnSoft, tint: color.warn, dot: color.sky },
  music: { icon: 'music', bg: color.accentSoft, tint: color.accentStrong, dot: color.lavender },
  coding: { icon: 'code', bg: color.goodSoft, tint: color.good, dot: color.mint },
  walk: { icon: 'walk', bg: color.goodSoft, tint: color.good, dot: color.sun },
  rest: { icon: 'moon', bg: color.track, tint: color.ink, dot: color.lavender },
};

/** Simple playful emblem for the activity's kind; purely decorative, hidden from screen readers. */
function ActivityIllustration({ kind }: { kind: ActivityKind }) {
  const art = ACTIVITY_ART[kind];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: 52,
        height: 52,
        borderRadius: radius.lg,
        backgroundColor: art.bg,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
      }}>
      <View
        style={{
          position: 'absolute',
          top: 7,
          right: 7,
          width: 10,
          height: 10,
          borderRadius: radius.pill,
          backgroundColor: art.dot,
        }}
      />
      <Icon name={art.icon} size={28} tint={art.tint} />
    </View>
  );
}

/**
 * "What else could that time have been?" One playful card from real, well-observed time (PRODUCT_SPEC §5.8). No
 * observed time, no card. The estimates are rough and the info sheet says how they are worked out.
 */
export function ComparisonCard({ home, labels }: { home: HomeData; labels: ReadonlyMap<string, string> }) {
  const [offset, setOffset] = useState(0);
  const [info, setInfo] = useState(false);

  const source =
    home.brain === 'paused' || home.brain === 'gathering'
      ? null
      : pickCardSource({
          todayRows: home.today,
          yesterdayRows: home.yesterday,
          names: labels,
          now: home.now,
          coveredUntil: home.coveredUntil,
          trackingSince: home.trackingSince,
        });
  const card = selectCard(source, offset);
  if (!card) return null;

  const open = () => {
    if (card.resource) void Linking.openURL(card.resource.url).catch(() => undefined);
  };

  return (
    <>
      <Card tone="tint">
        <Row gap={12} style={{ alignItems: 'center' }}>
          <ActivityIllustration kind={card.activity.kind} />
          <View style={{ flex: 1, gap: 4 }}>
            <Eyebrow>
              {card.header}
              {card.partial ? ' · today so far' : ' · yesterday'}
            </Eyebrow>
            <Body accessibilityLiveRegion="polite">{card.body}</Body>
          </View>
        </Row>
        {card.resource ? (
          <Button label={`Open ${card.resource.label}`} tone="secondary" icon="book" onPress={open} />
        ) : null}
        <Row>
          <Button label="Show another" tone="ghost" icon="swap" onPress={() => setOffset((n) => n + 1)} style={{ flex: 1 }} />
          <Button label="How is this estimated?" tone="ghost" icon="info" onPress={() => setInfo(true)} style={{ flex: 1 }} />
        </Row>
      </Card>

      <Sheet visible={info} title="How this is estimated" onClose={() => setInfo(false)}>
        <Card>
          <Heading>The arithmetic</Heading>
          <Body>{card.assumptions}</Body>
          <Small>
            {card.estimate.phrase} comes from {Math.round(source?.minutes ?? 0)} observed minutes, rounded down to whole
            units.
          </Small>
        </Card>
        <Body dim>
          These cards are playful guesses, never a claim about what you could or should have done. Time your phone could
          not observe is never counted, and no card appears without real observed time.
        </Body>
        {card.resource ? (
          <Small>
            Links on cards were checked on {LINKS_VERIFIED_ON}. Generic activities such as a walk have no link.
          </Small>
        ) : null}
      </Sheet>
    </>
  );
}

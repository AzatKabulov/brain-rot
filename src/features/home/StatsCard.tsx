import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { GROUP } from '../../domain/insights/daily';
import { todayTotals, type HomeData } from '../../services/home';
import { appLabel, formatAgo, formatMinutes } from '../../ui/format';
import { Body, Button, Card, Divider, Heading, Icon, Numeral, Row, Small, Text, useColumns } from '../../ui/kit';
import { color, radius, type IconName } from '../../ui/theme';

/** Today's tracked time, openings, visits, and how much of the day the phone could actually observe. */
export function StatsCard({
  home,
  labels,
  onOpenInsights,
}: {
  home: HomeData;
  labels: ReadonlyMap<string, string>;
  onOpenInsights: () => void;
}) {
  const [open, setOpen] = useState(false);
  const columns = useColumns(3);
  const totals = todayTotals(home.today);
  const apps = home.today.filter((r) => r.packageName !== GROUP).sort((a, b) => b.activeMs - a.activeMs);

  if (home.source.kind === 'none') {
    return (
      <Card>
        <Heading>Today</Heading>
        <Body dim>Usage numbers appear here once your Android phone is linked to your account.</Body>
      </Card>
    );
  }
  const fromAndroid = home.source.kind === 'remote';

  return (
    <Card>
      <Heading>{fromAndroid ? 'Today on your Android phone' : 'Today'}</Heading>
      <View style={{ flexDirection: columns === 1 ? 'column' : 'row', gap: 10, alignItems: 'stretch' }}>
        <StatTile icon="timer" tone="#FFF4D2" value={formatMinutes(totals.activeMs)} caption="in tracked apps" />
        <StatTile
          icon="phone"
          tone="#E3F4FF"
          value={String(totals.openings)}
          caption={totals.openings === 1 ? 'opening' : 'openings'}
        />
        <StatTile
          icon="eye"
          tone="#ECEAFB"
          value={String(totals.visits)}
          caption={totals.visits === 1 ? 'visit' : 'visits'}
        />
      </View>
      <Small>
        {home.coveredUntil === null
          ? 'Tracking has not started yet.'
          : `Observed up to ${formatAgo(home.now, home.coveredUntil)}. An opening is a visit of at least a minute.`}
      </Small>
      {apps.length > 0 ? (
        <>
          <Divider />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={open ? 'Hide apps' : `Show time by app, ${apps.length} apps`}
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen(!open)}
            style={{ minHeight: 44, justifyContent: 'center' }}>
            <Row gap={6}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: color.accentStrong }}>
                {open ? 'Hide apps' : `By app (${apps.length})`}
              </Text>
              <Icon name={open ? 'remove' : 'add'} size={18} tint={color.accentStrong} />
            </Row>
          </Pressable>
          {open
            ? apps.map((a) => (
                <Row key={a.packageName} style={{ justifyContent: 'space-between' }}>
                  <Body style={{ flex: 1 }}>{appLabel(a.packageName, labels)}</Body>
                  <Small>
                    {formatMinutes(a.activeMs)} · {a.openings} {a.openings === 1 ? 'opening' : 'openings'}
                  </Small>
                </Row>
              ))
            : null}
        </>
      ) : null}
      <Button label="Week, apps, and when you check" tone="ghost" icon="stats" onPress={onOpenInsights} />
    </Card>
  );
}

function StatTile({ icon, tone, value, caption }: { icon: IconName; tone: string; value: string; caption: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`${value} ${caption}`}
      style={{
        flex: 1,
        minHeight: 96,
        minWidth: 0,
        borderRadius: radius.lg,
        backgroundColor: tone,
        padding: 12,
        gap: 2,
        justifyContent: 'space-between',
      }}>
      <Icon name={icon} size={20} tint={color.ink} />
      <Numeral size={22}>{value}</Numeral>
      <Small style={{ color: color.ink }}>{caption}</Small>
    </View>
  );
}

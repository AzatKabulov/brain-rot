import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { MIN_COMPLETE_DAYS, MIN_DAY_COVERAGE, type DayStats } from '../../domain/insights/rollup';
import { WINDOW_LABELS } from '../../domain/insights/windows';
import { MIN_WINDOW_DAYS, type InsightsData } from '../../services/insights';
import { useApp } from '../../state/app';
import { appLabel, formatMinutes } from '../../ui/format';
import { Body, Card, Divider, Heading, Pill, Row, Sheet, Small, theme } from '../../ui/kit';
import { color } from '../../ui/theme';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const BAR_HEIGHT = 96;

const weekday = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00`).getDay()];

/** Seven days as bars. A pale bar is a day the phone did not fully observe: it shows what was seen, nothing more. */
function WeekBars({ days }: { days: readonly DayStats[] }) {
  const max = Math.max(1, ...days.map((d) => d.activeMs));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: BAR_HEIGHT + 40 }}>
      {days.map((d) => {
        const height = d.untracked ? 0 : Math.max(4, Math.round((d.activeMs / max) * BAR_HEIGHT));
        const label = d.untracked
          ? `${weekday(d.date)}: not tracked`
          : d.complete
            ? `${weekday(d.date)}: ${formatMinutes(d.activeMs)}`
            : `${weekday(d.date)}: not fully observed, ${formatMinutes(d.activeMs)} seen`;
        return (
          <View key={d.date} accessible accessibilityLabel={label} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            <Small>{d.untracked ? '' : String(Math.round(d.activeMs / 60_000))}</Small>
            <View style={{ height: BAR_HEIGHT, justifyContent: 'flex-end', width: '100%' }}>
              {d.untracked ? (
                <View style={{ height: 2, backgroundColor: theme.line, borderRadius: 1 }} />
              ) : (
                <View
                  style={{
                    height,
                    borderRadius: 8,
                    backgroundColor: d.complete ? theme.accent : theme.accentSoft,
                    borderWidth: d.complete ? 0 : 1,
                    borderColor: theme.accent,
                    borderStyle: d.complete ? 'solid' : 'dashed',
                  }}
                />
              )}
            </View>
            <Small>{weekday(d.date)}</Small>
          </View>
        );
      })}
    </View>
  );
}

function WindowBars({ windows }: { windows: readonly { window: keyof typeof WINDOW_LABELS; avgMs: number }[] }) {
  const max = Math.max(1, ...windows.map((w) => w.avgMs));
  return (
    <View style={{ gap: 10 }}>
      {windows.map((w) => (
        <View key={w.window} style={{ gap: 4 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Body>{WINDOW_LABELS[w.window]}</Body>
            <Body style={{ fontWeight: '700' }}>{formatMinutes(w.avgMs)}</Body>
          </Row>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: color.track, overflow: 'hidden' }}>
            <View style={{ height: 8, width: `${Math.round((w.avgMs / max) * 100)}%`, backgroundColor: theme.accent }} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Day and week views of tracked use, per app, when in the day, and focus: every average from fully observed days only. */
export function InsightsSheet({
  visible,
  onClose,
  labels,
}: {
  visible: boolean;
  onClose: () => void;
  labels: ReadonlyMap<string, string>;
}) {
  const load = useApp((s) => s.insights);
  const [data, setData] = useState<InsightsData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    load()
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, load]);

  return (
    <Sheet visible={visible} title="Insights" onClose={onClose}>
      {failed ? (
        <Card style={{ backgroundColor: theme.warnSoft }}>
          <Body>Could not read your history just now. Close this and open it again.</Body>
        </Card>
      ) : !data ? (
        <Body dim>Reading your history…</Body>
      ) : !data.available ? (
        <Card>
          <Body dim>
            There is nothing to show yet. Insights come from the phone that watches your apps: link your Android phone
            to this account, or start tracking here.
          </Body>
        </Card>
      ) : (
        <>
          <Card>
            <Heading>The last 7 days</Heading>
            <WeekBars days={data.thisWeek.days} />
            <Small>
              Minutes in tracked apps. A pale dashed bar is a day the phone did not see well enough (under{' '}
              {Math.round(MIN_DAY_COVERAGE * 100)}% of it), and today is always still in progress. Those days are
              shown, never averaged.
            </Small>
            {data.thisWeek.avgActiveMs === null ? (
              <Body dim>No fully observed day yet, so there is no average.</Body>
            ) : (
              <Body>
                About {formatMinutes(data.thisWeek.avgActiveMs)} a day, over {data.thisWeek.completeDays} fully observed{' '}
                {data.thisWeek.completeDays === 1 ? 'day' : 'days'}
                {data.thisWeek.avgOpenings !== null
                  ? `, with about ${Math.round(data.thisWeek.avgOpenings)} openings and ${Math.round(data.thisWeek.avgVisits ?? 0)} visits a day.`
                  : '.'}
              </Body>
            )}
            <Divider />
            <Body>{data.comparisonText}</Body>
            {data.comparison.kind === 'not-enough' ? (
              <Small>A comparison needs {MIN_COMPLETE_DAYS} fully observed days in each week.</Small>
            ) : null}
            {data.fromAndroid ? <Small>These numbers come from your Android phone.</Small> : null}
          </Card>

          <Card>
            <Heading>By app</Heading>
            {data.apps.length === 0 ? (
              <Body dim>Appears once a day has been fully observed.</Body>
            ) : (
              data.apps.map((a) => (
                <Row key={a.packageName} style={{ justifyContent: 'space-between' }}>
                  <Body style={{ flex: 1 }}>{appLabel(a.packageName, labels)}</Body>
                  <Small>
                    {formatMinutes(a.avgMs)} · {Math.round(a.share * 100)}% · {Math.round(a.avgOpenings)} openings
                  </Small>
                </Row>
              ))
            )}
            <Small>Daily averages. An opening is a visit of at least a minute.</Small>
          </Card>

          <Card>
            <Heading>When you check</Heading>
            {data.windows ? (
              <>
                <WindowBars windows={data.windows} />
                <Small>Average tracked time in each part of the day, over {data.windowDays} fully observed days.</Small>
              </>
            ) : (
              <Body dim>
                This needs {MIN_WINDOW_DAYS} fully observed days that the phone still has the details for. You have{' '}
                {data.windowDays}.
              </Body>
            )}
          </Card>

          <Card>
            <Heading>Focus</Heading>
            {data.thisWeek.sessions === 0 ? (
              <Body dim>No focus sessions in the last 7 days.</Body>
            ) : (
              <Body>
                {data.thisWeek.sessions} {data.thisWeek.sessions === 1 ? 'session' : 'sessions'} (
                {data.thisWeek.completedSessions} finished), {formatMinutes(data.thisWeek.focusMs)} away from tracked
                apps.
              </Body>
            )}
            <Small>Focus counts every day, because it is what you did, not what the phone saw.</Small>
          </Card>

          <Pill label="Missing time is never counted as zero" tone="dim" />
        </>
      )}
    </Sheet>
  );
}

import { useState } from 'react';
import { Platform, Text } from 'react-native';

import { FACT_KEYS, FACT_LABELS, type PlanFactsV1 } from '../../domain/coaching/plan-schema';
import { WINDOW_LABELS } from '../../domain/insights/windows';
import { Body, Button, Card, Heading, Row, Sheet, Small, theme } from '../../ui/kit';

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** Exactly what the plan writer sees (and nothing else), in plain language first and as raw data on request. */
export function FactsSheet({
  visible,
  facts,
  sent,
  onClose,
}: {
  visible: boolean;
  facts: PlanFactsV1 | null;
  /** True for a plan that was already made: these are the facts it was made from. */
  sent: boolean;
  onClose: () => void;
}) {
  const [raw, setRaw] = useState(false);
  if (!facts) return null;

  return (
    <Sheet visible={visible} title={sent ? 'What this plan was made from' : 'What would be sent'} onClose={onClose}>
      <Card style={{ backgroundColor: '#FFF1F6' }}>
        <Body>
          {sent
            ? 'These numbers were sent to the plan writer, and nothing else.'
            : 'Only these numbers are sent, and only when you press “Make my plan”.'}{' '}
          App names are the names shown on your phone. There are no package ids, no times of day, and no messages or
          content.
        </Body>
      </Card>

      <Heading>Each day</Heading>
      <Card>
        {facts.days.map((d) => (
          <Row key={d.date} style={{ justifyContent: 'space-between' }}>
            <Body>{d.date}</Body>
            <Small>
              {d.trackedMinutes} min · {d.openings} openings · {d.focusMinutes} focus min
            </Small>
          </Row>
        ))}
      </Card>

      <Heading>Averages</Heading>
      <Card>
        {FACT_KEYS.map((key) => (
          <Row key={key} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Body style={{ flex: 1 }}>{FACT_LABELS[key]}</Body>
            <Body style={{ fontWeight: '700' }}>{facts.metrics[key] ?? 'not enough data'}</Body>
          </Row>
        ))}
      </Card>

      {facts.apps.length > 0 ? (
        <>
          <Heading>Top apps</Heading>
          <Card>
            {facts.apps.map((a) => (
              <Row key={a.name} style={{ justifyContent: 'space-between' }}>
                <Body style={{ flex: 1 }}>{a.name}</Body>
                <Small>
                  {a.avgMinutes} min · {a.avgOpenings} openings a day
                </Small>
              </Row>
            ))}
          </Card>
        </>
      ) : null}

      {facts.windows.length > 0 ? (
        <>
          <Heading>When in the day</Heading>
          <Card>
            {facts.windows.map((w) => (
              <Row key={w.window} style={{ justifyContent: 'space-between' }}>
                <Body style={{ flex: 1 }}>{WINDOW_LABELS[w.window]}</Body>
                <Small>{w.avgMinutes} min a day</Small>
              </Row>
            ))}
          </Card>
        </>
      ) : null}

      <Heading>Focus and feedback</Heading>
      <Card>
        <Body>
          {facts.focus.sessions} focus {facts.focus.sessions === 1 ? 'session' : 'sessions'} ({facts.focus.completedSessions}{' '}
          finished), {facts.focus.minutes} minutes.
        </Body>
        <Body>
          Earlier plans: {facts.feedback.useful} days marked useful, {facts.feedback.tooHard} marked too hard
          {facts.feedback.tooHardActivityIds.length > 0 ? ` (${facts.feedback.tooHardActivityIds.join(', ')})` : ''}.
        </Body>
      </Card>

      <Button label={raw ? 'Hide the exact data' : 'Show the exact data'} tone="ghost" onPress={() => setRaw(!raw)} />
      {raw ? (
        <Card>
          <Text selectable style={{ fontFamily: MONO, fontSize: 11, lineHeight: 15, color: theme.ink }}>
            {JSON.stringify(facts, null, 2)}
          </Text>
        </Card>
      ) : null}
    </Sheet>
  );
}

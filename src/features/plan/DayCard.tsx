import { Linking } from 'react-native';

import { activityById } from '../../domain/alternatives/catalog';
import { estimateFor } from '../../domain/alternatives/estimate';
import {
  FACT_LABELS,
  type FeedbackRating,
  type PlanDay,
  type PlanFactsV1,
} from '../../domain/coaching/plan-schema';
import { citedValue } from '../../domain/coaching/verify';
import { Body, Button, Card, Chip, Heading, Pill, Row, Small } from '../../ui/kit';
import { color } from '../../ui/theme';

export type DayTiming = 'earlier' | 'today' | 'upcoming' | 'draft';

/** One day of a plan: what to try, how long, why (from the user's own numbers), an easier way, and feedback. */
export function DayCard({
  day,
  facts,
  timing,
  rating,
  canEdit,
  onEdit,
  onRate,
}: {
  day: PlanDay;
  facts: PlanFactsV1;
  timing: DayTiming;
  rating: FeedbackRating | null;
  canEdit: boolean;
  onEdit: () => void;
  onRate: (rating: FeedbackRating) => void;
}) {
  const activity = activityById(day.activity.id);
  const estimate = activity ? estimateFor(activity, day.activity.minutes) : null;
  const cited = day.cites
    .map((key) => {
      const value = citedValue(facts, key);
      return value === null ? null : `${value} ${FACT_LABELS[key]}`;
    })
    .filter((line): line is string => line !== null);
  const canRate = timing === 'earlier' || timing === 'today';

  return (
    <Card style={timing === 'today' ? { borderColor: color.accentStrong, borderWidth: 2 } : undefined}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Heading>Day {day.day}</Heading>
        {timing === 'today' ? <Pill label="Today" tone="accent" icon="sun" /> : null}
        {day.edited ? <Pill label="Your change" tone="dim" /> : null}
      </Row>
      <Body style={{ fontWeight: '700' }}>{day.action}</Body>
      <Body dim>
        {activity?.title ?? 'An activity'} · {day.activity.minutes} min
        {estimate ? ` · ${estimate.phrase}` : ''}
      </Body>
      {day.edited ? <Small>You chose this one yourself.</Small> : <Body>{day.why}</Body>}
      {!day.edited && cited.length > 0 ? <Small>From your numbers: {cited.join(' · ')}</Small> : null}
      <Small>Too much today? {day.easierFallback}</Small>

      {activity?.resource ? (
        <Button
          label={`Open ${activity.resource.label}`}
          tone="secondary"
          icon="book"
          onPress={() => void Linking.openURL(activity.resource!.url).catch(() => undefined)}
        />
      ) : null}

      {canRate ? (
        <Row style={{ flexWrap: 'wrap' }}>
          <Small>How was it?</Small>
          <Chip label="Useful" icon="thumbUp" selected={rating === 'useful'} onPress={() => onRate('useful')} />
          <Chip label="Too hard" icon="thumbDown" selected={rating === 'too_hard'} onPress={() => onRate('too_hard')} />
        </Row>
      ) : null}
      {canEdit ? <Button label="Change this day" tone="ghost" icon="edit" onPress={onEdit} /> : null}
    </Card>
  );
}

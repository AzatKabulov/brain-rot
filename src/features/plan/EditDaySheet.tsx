import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { ACTIVITIES, ACTIVITY_KINDS, activityById, type ActivityKind } from '../../domain/alternatives/catalog';
import type { PlanDay, PlanV1 } from '../../domain/coaching/plan-schema';
import { minutesRange } from '../../domain/coaching/progress';
import { Body, Button, Chip, Row, Sheet, Small, Stepper, Text } from '../../ui/kit';
import { color } from '../../ui/theme';

const KIND_LABELS: Record<ActivityKind, string> = {
  reading: 'Reading',
  learning: 'Learning',
  music: 'Music',
  coding: 'Coding',
  walk: 'Walking',
  rest: 'Rest',
};

/** Swap one day for another activity from the list, and set its minutes. Your plan: nothing here is checked against your habits. */
export function EditDaySheet({
  plan,
  day,
  onSave,
  onClose,
}: {
  plan: PlanV1;
  day: PlanDay | null;
  onSave: (change: { activityId: string; minutes: number }) => Promise<string | null>;
  onClose: () => void;
}) {
  // Re-mounted per day so the choices start from that day's current activity.
  return (
    <Sheet visible={day !== null} title={day ? `Change day ${day.day}` : 'Change day'} onClose={onClose}>
      {day ? <Editor key={day.day} plan={plan} day={day} onSave={onSave} onClose={onClose} /> : null}
    </Sheet>
  );
}

function Editor({
  plan,
  day,
  onSave,
  onClose,
}: {
  plan: PlanV1;
  day: PlanDay;
  onSave: (change: { activityId: string; minutes: number }) => Promise<string | null>;
  onClose: () => void;
}) {
  const [activityId, setActivityId] = useState(day.activity.id);
  const [minutes, setMinutes] = useState(day.activity.minutes);
  const [kind, setKind] = useState<ActivityKind>(activityById(day.activity.id)?.kind ?? 'reading');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const range = minutesRange(activityId, plan);

  const pick = (id: string) => {
    setActivityId(id);
    setProblem(null);
    const next = minutesRange(id, plan);
    const activity = activityById(id);
    if (next && activity) setMinutes(Math.min(next.max, Math.max(next.min, activity.minutes.default)));
  };

  const save = async () => {
    setSaving(true);
    const reason = await onSave({ activityId, minutes });
    setSaving(false);
    if (reason) setProblem(reason);
    else onClose();
  };

  return (
    <>
      <Small>
        Pick anything from the list. Your own choice replaces the suggestion for this day, and the reason shown for it
        goes away.
      </Small>
      <Row style={{ flexWrap: 'wrap' }}>
        {ACTIVITY_KINDS.map((k) => (
          <Chip key={k} label={KIND_LABELS[k]} selected={kind === k} onPress={() => setKind(k)} />
        ))}
      </Row>
      <View style={{ gap: 6 }}>
        {ACTIVITIES.filter((a) => a.kind === kind).map((a) => {
          const selected = a.id === activityId;
          return (
            <Pressable
              key={a.id}
              accessibilityRole="radio"
              accessibilityLabel={a.title}
              accessibilityState={{ selected }}
              onPress={() => pick(a.id)}
              style={{
                minHeight: 48,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: selected ? color.accentStrong : color.line,
                backgroundColor: selected ? color.accentSoft : color.surface,
                paddingHorizontal: 14,
                paddingVertical: 10,
                justifyContent: 'center',
              }}>
              <Text style={{ fontSize: 16, lineHeight: 22, color: color.ink, fontWeight: selected ? '700' : '400' }}>{a.title}</Text>
            </Pressable>
          );
        })}
      </View>
      {range ? (
        <Stepper
          label="Minutes"
          value={minutes}
          min={range.min}
          max={range.max}
          step={5}
          onChange={(value) => {
            setMinutes(value);
            setProblem(null);
          }}
        />
      ) : null}
      {range ? (
        <Small>
          This activity takes {range.min}–{range.max} minutes at {plan.intensity} intensity.
        </Small>
      ) : null}
      {problem ? <Body accessibilityLiveRegion="polite" style={{ color: color.bad, fontWeight: '700' }}>{problem}</Body> : null}
      <Button label="Save this day" onPress={() => void save()} loading={saving} />
    </>
  );
}

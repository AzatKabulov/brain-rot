import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { describeRoutine, ROUTINE_BOUNDS, type Routine } from '../../domain/focus/routines';
import { useApp } from '../../state/app';
import { Body, Button, Card, Chip, Field, Heading, Row, Sheet, Small, Stepper } from '../../ui/kit';
import { color } from '../../ui/theme';

type Draft = {
  id?: string;
  name: string;
  workMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  blocks: number;
  longBreakEvery: number;
};

const NEW_DRAFT: Draft = { name: '', workMin: 40, shortBreakMin: 8, longBreakMin: 20, blocks: 3, longBreakEvery: 0 };

export function FocusStartSheet({
  visible,
  routines,
  observed,
  onClose,
}: {
  visible: boolean;
  routines: Routine[];
  observed: boolean;
  onClose: () => void;
}) {
  const { startFocus, saveRoutine, removeRoutine } = useApp();
  const [selectedId, setSelectedId] = useState(routines[0]?.id ?? 'pomodoro');
  const [intention, setIntention] = useState('');
  const [starting, setStarting] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const selected = routines.find((r) => r.id === selectedId) ?? routines[0];

  const start = async () => {
    if (!selected) return;
    setStarting(true);
    try {
      const conflict = await startFocus(selected, intention.trim() || null);
      if (conflict) {
        // Only one session runs at a time across the account's phones.
        Alert.alert(
          `Focus is already running on your ${conflict.deviceName}`,
          'Show it here instead, or start a separate session on this phone anyway.',
          [
            { text: 'Show it', onPress: onClose },
            {
              text: 'Start here anyway',
              style: 'destructive',
              onPress: () => {
                void startFocus(selected, intention.trim() || null, true).then(() => {
                  setIntention('');
                  onClose();
                });
              },
            },
          ],
        );
        return;
      }
      setIntention('');
      onClose();
    } finally {
      setStarting(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    const result = await saveRoutine(draft);
    if (!result.ok) return setErrors(result.errors);
    setSelectedId(result.routine.id);
    setDraft(null);
    setErrors([]);
  };

  if (draft) {
    const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
    const b = ROUTINE_BOUNDS;
    return (
      <Sheet
        visible={visible}
        title={draft.id ? 'Edit routine' : 'New routine'}
        onClose={onClose}
        footer={
          <>
            <Button label="Save routine" onPress={save} />
            <Button
              label="Back"
              tone="ghost"
              onPress={() => {
                setDraft(null);
                setErrors([]);
              }}
            />
          </>
        }>
        <Field
          label="Name"
          value={draft.name}
          onChangeText={(name) => set({ name })}
          placeholder="Deep work"
          maxLength={40}
        />
        <Stepper
          label="Work time"
          value={draft.workMin}
          min={b.workMin.min}
          max={b.workMin.max}
          step={5}
          suffix=" min"
          onChange={(workMin) => set({ workMin })}
        />
        <Stepper
          label="Short break"
          value={draft.shortBreakMin}
          min={b.shortBreakMin.min}
          max={b.shortBreakMin.max}
          suffix=" min"
          onChange={(shortBreakMin) => set({ shortBreakMin })}
        />
        <Stepper
          label="Long break"
          value={draft.longBreakMin}
          min={b.longBreakMin.min}
          max={b.longBreakMin.max}
          step={5}
          suffix=" min"
          onChange={(longBreakMin) => set({ longBreakMin })}
        />
        <Stepper
          label="Blocks"
          value={draft.blocks}
          min={b.blocks.min}
          max={b.blocks.max}
          onChange={(blocks) => set({ blocks })}
        />
        <Stepper
          label="Long break every"
          value={draft.longBreakEvery}
          min={0}
          max={8}
          onChange={(longBreakEvery) => set({ longBreakEvery })}
          format={(v) => (v === 0 ? 'never' : `${v} blocks`)}
        />
        {errors.map((e) => (
          <Small key={e} style={{ color: color.bad, fontWeight: '700' }}>
            {e}
          </Small>
        ))}
      </Sheet>
    );
  }

  return (
    <Sheet
      visible={visible}
      title="Start focus"
      onClose={onClose}
      footer={<Button label="Start" onPress={start} loading={starting} disabled={!selected} />}>
      {routines.map((r) => {
        const active = r.id === selected?.id;
        return (
          <Pressable
            key={r.id}
            accessibilityRole="radio"
            accessibilityLabel={`${r.name}. ${describeRoutine(r)}`}
            accessibilityState={{ selected: active }}
            onPress={() => setSelectedId(r.id)}
            style={{ minHeight: 44 }}>
            <Card tone={active ? 'tint' : 'default'} style={[{ gap: 4 }, active && { borderColor: color.accentStrong, borderWidth: 2 }]}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Heading>{r.name}</Heading>
                {!r.builtin ? (
                  <Row gap={6}>
                    <Chip label="Edit" onPress={() => setDraft({ ...r })} />
                    <Chip
                      label="Delete"
                      onPress={() =>
                        Alert.alert('Delete this routine?', r.name, [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Delete', style: 'destructive', onPress: () => void removeRoutine(r.id) },
                        ])
                      }
                    />
                  </Row>
                ) : null}
              </Row>
              <Small>{describeRoutine(r)}</Small>
            </Card>
          </Pressable>
        );
      })}
      <Button label="New routine" tone="secondary" onPress={() => setDraft(NEW_DRAFT)} />
      <Field
        label="What will you work on? (optional)"
        value={intention}
        onChangeText={setIntention}
        placeholder="Revise chapter 3"
        maxLength={80}
      />
      <View style={{ gap: 4 }}>
        <Body dim>
          {observed
            ? 'Your apps stay usable. If a tracked app opens during a work block, you get one gentle nudge.'
            : 'This phone cannot see other apps, so this session runs on the timer only.'}
        </Body>
        <Small>
          Minutes spent in tracked apps do not count toward focus credit. You need at least 10 eligible minutes.
        </Small>
      </View>
    </Sheet>
  );
}
